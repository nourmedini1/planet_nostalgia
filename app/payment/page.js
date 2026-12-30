"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import RetroNav from "../../components/RetroNav";

const PLANS = [
  { id: "monthly", label: "Creator Monthly", price: "$4.99", note: "Unlimited fan art uploads + Artist badge" },
  { id: "yearly", label: "Studio Yearly", price: "$39.99", note: "Save 33% + Featured on the Home wall" },
];

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .pay-page {
    --ink: #2b1b5a;
    --pn-cream: #fbf5e0;
    --pn-yellow: #ffe45c;
    --pn-pink: #ff7eb6;
    --pn-teal: #3ed6c4;
    min-height: 100vh;
    padding: 20px 28px 48px;
    background-color: var(--pn-cream);
    background-image: radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px;
    color: var(--ink);
    font-family: 'Fredoka', sans-serif;
    box-sizing: border-box;
  }
  .pay-wrap {
    max-width: 920px;
    margin: 34px auto 0;
    display: grid;
    grid-template-columns: 1fr 1.15fr;
    gap: 28px;
    align-items: start;
  }
  @media (max-width: 780px) {
    .pay-wrap { grid-template-columns: 1fr; }
  }
  .card {
    background: #fffdf8;
    border: 4px solid var(--ink);
    border-radius: 30px;
    box-shadow: 7px 7px 0 var(--ink);
    padding: 28px;
    box-sizing: border-box;
  }
  .summary-card {
    background: var(--pn-teal);
  }
  .demo-pill {
    display: inline-block;
    background: var(--pn-yellow);
    border: 3px solid var(--ink);
    border-radius: 999px;
    padding: 4px 14px;
    font-family: 'Chewy', cursive;
    font-size: 0.95rem;
    box-shadow: 3px 3px 0 var(--ink);
    margin-bottom: 14px;
  }
  .pay-title {
    font-family: 'Chewy', cursive;
    font-size: 2.5rem;
    margin: 0 0 10px;
    line-height: 1.05;
  }
  .plan-option {
    width: 100%;
    text-align: left;
    background: #fffdf8;
    border: 3px solid var(--ink);
    border-radius: 18px;
    padding: 14px 16px;
    margin-top: 12px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Fredoka', sans-serif;
    color: var(--ink);
    display: flex;
    justify-content: space-between;
    align-items: center;
    transition: transform 0.12s ease, background 0.12s ease;
  }
  .plan-option.selected {
    background: var(--pn-yellow);
    transform: translate(-2px, -2px);
  }
  .plan-name { font-family: 'Chewy', cursive; font-size: 1.25rem; display: block; }
  .plan-note { font-size: 0.88rem; opacity: 0.9; }
  .plan-price { font-family: 'Chewy', cursive; font-size: 1.45rem; }
  .field-group { margin-bottom: 16px; }
  .field-label {
    display: block;
    font-family: 'Chewy', cursive;
    font-size: 1.05rem;
    margin-bottom: 6px;
  }
  .retro-input {
    width: 100%;
    box-sizing: border-box;
    border: 3px solid var(--ink);
    border-radius: 18px;
    padding: 11px 16px;
    font-family: 'Fredoka', sans-serif;
    font-size: 1rem;
    font-weight: 600;
    color: var(--ink);
    box-shadow: 3px 3px 0 var(--ink);
    background: #fff;
    outline: none;
  }
  .retro-input:focus { background: #fffde0; }
  .row-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  .btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: var(--ink);
    background: var(--pn-yellow);
    border: 3px solid var(--ink);
    border-radius: 16px;
    padding: 10px 22px;
    box-shadow: 4px 4px 0 var(--ink);
    cursor: pointer;
    font-family: 'Chewy', cursive;
    font-size: 1.25rem;
    transition: transform .12s, box-shadow .12s, background .12s;
  }
  .btn:hover:not(:disabled) {
    background: var(--pn-pink);
    transform: translate(-2px, -3px) rotate(-1deg);
    box-shadow: 6px 7px 0 var(--ink);
  }
  .btn:disabled { opacity: 0.7; cursor: wait; }
  .pay-btn { width: 100%; margin-top: 8px; }
  .back-link {
    display: inline-block;
    margin-top: 14px;
    color: #4a2ea0;
    font-weight: 600;
    text-decoration: none;
  }
  .back-link:hover { text-decoration: underline; }
  .status-box {
    margin-top: 14px;
    padding: 12px 14px;
    border: 3px solid var(--ink);
    border-radius: 14px;
    background: #ffe45c;
    font-weight: 600;
    text-align: center;
  }
  .success-box {
    background: var(--pn-teal);
    font-family: 'Chewy', cursive;
    font-size: 1.25rem;
  }
`;

function formatCardNumber(value) {
  return value
    .replace(/\D/g, "")
    .slice(0, 16)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

function formatExpiry(value) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

export default function ArtistPaymentPage() {
  const router = useRouter();
  const [planId, setPlanId] = useState("monthly");
  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [status, setStatus] = useState("");
  const [paid, setPaid] = useState(false);
  const [processing, setProcessing] = useState(false);

  const selectedPlan = PLANS.find((p) => p.id === planId) || PLANS[0];

  function handlePay(e) {
    e.preventDefault();
    if (!cardName.trim() || cardNumber.replace(/\s/g, "").length < 12 || expiry.length < 4 || cvc.length < 3) {
      setStatus("Fill in any pretend card details above to test checkout!");
      return;
    }

    setProcessing(true);
    setStatus("Processing fake coins... ✨");

    setTimeout(() => {
      if (typeof window !== "undefined") {
        localStorage.setItem("planet_nostalgia_artist_pass", planId);
      }
      setProcessing(false);
      setPaid(true);
      setStatus(`All set! Your ${selectedPlan.label} Artist Pass is active (demo).`);
      setTimeout(() => {
        router.push("/library");
      }, 1100);
    }, 900);
  }

  return (
    <div className="pay-page">
      <style>{css}</style>
      <RetroNav mode="auth-signup" />

      <main className="pay-wrap">
        <section className="card summary-card" aria-label="Artist Pass Summary">
          <span className="demo-pill">DEMO CHECKOUT • NO REAL CHARGE</span>
          <h1 className="pay-title">Artist Pass</h1>
          <p style={{ margin: "0 0 12px", fontWeight: 600 }}>
            Unlock your creator badge, post retro fan art, and get featured on Planet Nostalgia.
          </p>

          {PLANS.map((plan) => (
            <button
              key={plan.id}
              type="button"
              className={`plan-option ${planId === plan.id ? "selected" : ""}`}
              onClick={() => setPlanId(plan.id)}
            >
              <span>
                <span className="plan-name">{plan.label}</span>
                <span className="plan-note">{plan.note}</span>
              </span>
              <span className="plan-price">{plan.price}</span>
            </button>
          ))}

          <div style={{ marginTop: "20px", fontWeight: 600, display: "flex", justifyContent: "space-between", fontSize: "1.15rem" }}>
            <span>Total due today (pretend)</span>
            <span style={{ fontFamily: "'Chewy', cursive", fontSize: "1.4rem" }}>{selectedPlan.price}</span>
          </div>
        </section>

        <form className="card" onSubmit={handlePay}>
          <h2 className="pay-title" style={{ fontSize: "2rem", marginBottom: "18px" }}>
            Payment Details
          </h2>

          <div className="field-group">
            <label className="field-label" htmlFor="card-name">Name on card</label>
            <input
              id="card-name"
              type="text"
              className="retro-input"
              placeholder="Sam Manson"
              value={cardName}
              onChange={(e) => setCardName(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="card-num">Card number (fake)</label>
            <input
              id="card-num"
              type="text"
              inputMode="numeric"
              className="retro-input"
              placeholder="4242 4242 4242 4242"
              value={cardNumber}
              onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
            />
          </div>

          <div className="row-2">
            <div className="field-group">
              <label className="field-label" htmlFor="card-exp">Expiry</label>
              <input
                id="card-exp"
                type="text"
                inputMode="numeric"
                className="retro-input"
                placeholder="12/28"
                value={expiry}
                onChange={(e) => setExpiry(formatExpiry(e.target.value))}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="card-cvc">CVC</label>
              <input
                id="card-cvc"
                type="text"
                inputMode="numeric"
                className="retro-input"
                placeholder="123"
                maxLength={4}
                value={cvc}
                onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
            </div>
          </div>

          <button type="submit" className="btn pay-btn" disabled={processing || paid}>
            {processing ? "Processing..." : paid ? "Artist Pass Unlocked!" : `Pay ${selectedPlan.price} (Demo)`}
          </button>

          {status && (
            <div className={`status-box ${paid ? "success-box" : ""}`} aria-live="polite">
              {status}
            </div>
          )}

          <div style={{ textAlign: "center" }}>
            <Link href="/signup" className="back-link">← Back to Sign up</Link>
          </div>
        </form>
      </main>
    </div>
  );
}
