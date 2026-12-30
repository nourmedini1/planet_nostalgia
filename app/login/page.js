"use client";

import { useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
<RetroNav mode="auth-login"/>

const loginStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pn-login-container {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ff7eb6;
    min-height: 100vh;
    padding: 20px 28px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pn-login-center {
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: calc(100vh - 120px);
    padding: 24px 0;
  }
  .pn-login-card {
    box-sizing: border-box;
    width: 100%;
    max-width: 580px;
    min-height: 560px;
    background: #fffdf8;
    border: 4px solid var(--ink);
    border-radius: 42px;
    box-shadow: 8px 8px 0 var(--ink);
    padding: 48px 38px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    position: relative;
  }
  .pn-login-heading {
    font-family: 'Fredoka', sans-serif;
    font-weight: 600;
    font-size: 3.5rem;
    margin: 0;
    color: var(--ink);
    letter-spacing: 0.5px;
    text-align: center;
  }
  .pn-login-fields {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  .pn-login-input-wrap {
    position: relative;
    width: 100%;
    max-width: 380px;
  }
  .pn-login-input {
    width: 100%;
    box-sizing: border-box;
    border: 3.5px solid var(--ink);
    border-radius: 26px;
    padding: 12px 20px;
    font-family: 'Fredoka', sans-serif;
    font-size: 1.05rem;
    font-weight: 600;
    color: var(--ink);
    box-shadow: 4px 4px 0 var(--ink);
    outline: none;
    background: #ffffff;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
  }
  .pn-login-input:focus {
    background: #fffdf0;
    transform: translateY(-2px);
    box-shadow: 6px 6px 0 var(--ink);
  }
  .pn-eye-btn {
    position: absolute;
    right: 16px;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    cursor: pointer;
    font-size: 1.4rem;
    color: var(--ink);
    padding: 0;
    user-select: none;
  }
  .pn-connect-btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: var(--ink);
    background: var(--pn-yellow);
    border: 3.5px solid var(--ink);
    border-radius: 18px;
    padding: 10px 34px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.35rem;
    transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease;
    min-width: 150px;
  }
  .pn-connect-btn:hover {
    background: var(--pn-pink);
    transform: translate(-2px, -3px) rotate(-1.5deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .pn-connect-btn:active {
    transform: translate(2px, 2px);
    box-shadow: 2px 2px 0 var(--ink);
  }
  .pn-forgot-btn {
    background: transparent;
    border: none;
    cursor: pointer;
    color: #432b85;
    font-family: 'Fredoka', sans-serif;
    font-size: 1.05rem;
    font-weight: 600;
    text-decoration: none;
    margin-top: 10px;
  }
  .pn-forgot-btn:hover {
    text-decoration: underline;
  }
  .pn-status-msg {
    font-family: 'Fredoka', sans-serif;
    font-weight: 600;
    margin: 4px 0 0;
    color: #2b1b5a;
    text-align: center;
  }
`;

export default function LoginPage() {
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [feedback, setFeedback] = useState("");

  function handleConnect(e) {
    e.preventDefault();
    if (!identity.trim() || !password.trim()) {
      setFeedback("Please enter both your identifier and password.");
      return;
    }
    if (typeof window !== "undefined") {
        const existingRole = localStorage.getItem("planet_nostalgia_role");
        if (!existingRole) {
            localStorage.setItem("planet_nostalgia_role", "user");
        }
    }

    setFeedback("Yay! Connected successfully. Returning to base...");
    setTimeout(() => {
    window.location.href = "/library";
    }, 600);
    }

  function handleForgotPassword() {
    setFeedback("Password reset link sent! (Check your inbox, or maybe your spam folder...)");
  }

  return (
    <div className="pn-login-container">
      <style>{loginStyles}</style>
      <RetroNav mode="auth-login" />

      <main className="pn-login-center">
        <form className="pn-login-card" onSubmit={handleConnect}>
          <h1 className="pn-login-heading">Weclcome Back!</h1>

          <div className="pn-login-fields">
            <div className="pn-login-input-wrap">
              <input
                type="text"
                className="pn-login-input"
                placeholder="Email or Username"
                value={identity}
                onChange={(e) => setIdentity(e.target.value)}
              />
            </div>

            <div className="pn-login-input-wrap">
              <input
                type={showPassword ? "text" : "password"}
                className="pn-login-input"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="pn-eye-btn"
                aria-label="Toggle password visibility"
                onClick={() => setShowPassword(!showPassword)}
              >
                👁
              </button>
            </div>

            {feedback && <p className="pn-status-msg">{feedback}</p>}
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
            <button type="submit" className="pn-connect-btn">
              Connect
            </button>

            <button
              type="button"
              className="pn-forgot-btn"
              onClick={handleForgotPassword}
            >
              Forgot Password ?
            </button>

            <Link href="/signup" className="pn-forgot-btn" style={{ fontSize: "0.95rem" }}>
              Need an account? Sign up
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}