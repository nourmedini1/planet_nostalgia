import asyncio
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field


class StaleRun(Exception):
    """The caller belongs to a cancelled or superseded run."""


@dataclass
class RunContext:
    run_id: str
    conversation_id: str
    user_id: str
    generation: int
    capability: str
    commit_lock: asyncio.Lock
    closed: bool = False
    counters: dict[str, int] = field(default_factory=dict)
    children: set[asyncio.Task] = field(default_factory=set)
    telemetry: list[dict] = field(default_factory=list)

    def check(self):
        if self.closed:
            raise StaleRun("This run is no longer active.")

    def consume(self, name: str, limit: int):
        self.check()
        if self.counters.get(name, 0) >= limit:
            from .providers import ProviderError

            raise ProviderError("budget_exhausted", f"The per-turn {name} limit was reached.")
        self.counters[name] = self.counters.get(name, 0) + 1

    @asynccontextmanager
    async def mutation(self):
        async with self.commit_lock:
            self.check()
            yield


current_run: ContextVar[RunContext | None] = ContextVar("planet_run", default=None)


@asynccontextmanager
async def mutation_guard(ctx: RunContext | None):
    if ctx:
        async with ctx.mutation():
            yield
    else:
        yield
