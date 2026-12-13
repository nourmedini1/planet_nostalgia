import asyncio

import uvicorn
from fastapi import FastAPI, Header, HTTPException

from .context import StaleRun
from .models import StrictModel
from .runs import RunSupervisor
from .tools import ToolService
from .presentation import public_tool_view


class Invocation(StrictModel):
    arguments: dict


class Gateway:
    def __init__(self, service: ToolService, supervisor: RunSupervisor):
        self.service, self.supervisor = service, supervisor
        self.directory = service.settings.runtime_dir / "gateway"
        self.socket_path = self.directory / "api.sock"
        self.app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
        self.server = None
        self.task = None
        self.socket_inode = None

        @self.app.post("/tools/{name}")
        async def invoke(name: str, body: Invocation, authorization: str = Header("")):
            try:
                ctx = supervisor.authorize(authorization.removeprefix("Bearer "))
            except StaleRun:
                raise HTTPException(409, "Run capability is invalid or expired.")
            task = asyncio.current_task()
            ctx.children.add(task)
            try:
                await supervisor.emit(ctx, "progress", {"tool": name, "status": "running"})
                result = await service.call(name, body.arguments, ctx)
                # Public structured tool outputs; never scripts, reasoning traces or answer keys.
                await supervisor.emit(
                    ctx, "tool_result", {"tool": name, "result": result.model_dump(mode="json")}
                )
                return public_tool_view(result.model_dump(mode="json"))
            except StaleRun:
                raise HTTPException(409, "This run has ended.")
            finally:
                ctx.children.discard(task)

    async def start(self):
        self.directory.mkdir(parents=True, exist_ok=True)
        self.directory.chmod(0o755)
        self.socket_path.unlink(missing_ok=True)
        self.server = uvicorn.Server(
            uvicorn.Config(self.app, uds=str(self.socket_path), log_level="warning", access_log=False)
        )
        # The public API owns signals. This server runs in the same event loop.
        from contextlib import nullcontext

        self.server.capture_signals = nullcontext
        self.task = asyncio.create_task(self.server.serve(), name="planet-tool-gateway")
        for _ in range(100):
            if self.server.started:
                self.socket_path.chmod(
                    0o666
                )  # sandbox UID differs; every request also requires a scoped capability
                self.socket_inode = self.socket_path.stat().st_ino
                return
            if self.task.done():
                await self.task
            await asyncio.sleep(0.05)
        raise RuntimeError("Tool gateway did not start.")

    async def stop(self):
        if self.server:
            self.server.should_exit = True
        if self.task:
            await asyncio.wait_for(self.task, timeout=10)
        # A catalog-mode app never owned a gateway. Its teardown must not
        # unlink another live app's socket (e.g. during isolated API tests).
        if self.socket_inode is not None:
            try:
                if self.socket_path.stat().st_ino == self.socket_inode:
                    self.socket_path.unlink()
            except FileNotFoundError:
                pass
            self.socket_inode = None
