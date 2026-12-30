"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import RetroNav from "../../../components/RetroNav";
import RetroSidebar from "../../../components/RetroSidebar";
import {
  addToWatchlist,
  removeFromWatchlist,
  isInWatchlist,
} from "../../../components/shows";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || ""; // e.g. http://localhost:8080

export default function ShowDetailPage() {
  const params = useParams();
  const slug = params?.slug;

  const [show, setShow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState("Characters");
  const [inWatch, setInWatch] = useState(false);
  const [starRating, setStarRating] = useState(0);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    const role = localStorage.getItem("planet_nostalgia_role");
    const username = localStorage.getItem("planet_nostalgia_username");
    setIsLoggedIn(Boolean(role || username));
  }, []);

  useEffect(() => {
    if (!slug) return;

    let cancelled = false;
    setLoading(true);
    setError("");

    async function loadShow() {
      try {
        // Replace with your real backend route, e.g. `${API_BASE}/api/shows/${slug}`
        const res = await fetch(`${API_BASE}/api/shows/${encodeURIComponent(slug)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Show not found");
        }
        const data = await res.json();
        if (!cancelled) {
          setShow(data);
          setInWatch(isInWatchlist(data.slug || slug));
        }
      } catch (err) {
        if (!cancelled) {
          setError("Could not load this cartoon from the API.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadShow();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  function handleWatchlistToggle() {
    const targetSlug = show?.slug || slug;
    if (!targetSlug) return;

    if (inWatch) {
      removeFromWatchlist(targetSlug);
      setInWatch(false);
    } else {
      addToWatchlist(targetSlug);
      setInWatch(true);
    }
  }

  // Keep your existing styles & RetroNav / RetroSidebar wrapper
  if (loading) {
    return (
      <div className="library-detail-page">
        <RetroNav mode={isLoggedIn ? "app" : "logged-out"} />
        <div className="detail-body-layout">
          <RetroSidebar />
          <main className="detail-main-stage">
            <p>Loading cartoon details...</p>
          </main>
        </div>
      </div>
    );
  }

  if (error || !show) {
    return (
      <div className="library-detail-page">
        <RetroNav mode={isLoggedIn ? "app" : "logged-out"} />
        <div className="detail-body-layout">
          <RetroSidebar />
          <main className="detail-main-stage">
            <h1>Cartoon not found</h1>
            <p>{error || "This show does not exist."}</p>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="library-detail-page">
      <RetroNav mode={isLoggedIn ? "app" : "logged-out"} />
      <div className="detail-body-layout">
        <RetroSidebar />
        <main className="detail-main-stage">
          <div className="top-meta-banner">
            <h2 className="banner-show-name">{show.title}</h2>
            <div className="banner-tags-row">
              {["Characters", "Seasons", "Dubbed", "Streaming platforms"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`pill-action-chip ${activeTab === tab ? "active" : ""}`}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="show-stage-split">
            <div className="poster-column">
              <img
                src={show.posterUrl || `/posters/${show.slug}.jpg`}
                alt={show.title}
                className="cartoon-poster-img"
              />
              <button
                type="button"
                className="col-btn add-watchlist-btn"
                onClick={handleWatchlistToggle}
              >
                {inWatch ? "✓ In Watchlist" : "Add to Watchlist"}
              </button>
              {/* Keep your star rating + Reviews button */}
            </div>

            <article className="synopsis-purple-box">
              <div className="corner-score-badge">{show.rating ?? "N/A"}</div>
              <div className="narrative-text">
                <p className="narrative-paragraph">
                  <strong>{show.title}</strong>
                  {show.creator ? ` — created by ${show.creator}` : ""}
                  {show.studio ? ` for ${show.studio}` : ""}
                  {show.runDates ? ` (${show.runDates})` : ""}.
                </p>
                <p className="narrative-paragraph">{show.synopsis}</p>

                <div id="tab-info-area" className="interactive-tab-detail">
                  {activeTab === "Characters" && (
                    <p style={{ margin: 0 }}>
                      <strong>Key Characters:</strong>{" "}
                      {Array.isArray(show.characters) && show.characters.length
                        ? show.characters.join(", ")
                        : "Not listed yet"}
                    </p>
                  )}
                  {activeTab === "Seasons" && (
                    <p style={{ margin: 0 }}>
                      <strong>Available Seasons:</strong> {show.seasons || "Not listed yet"}
                    </p>
                  )}
                  {activeTab === "Dubbed" && (
                    <p style={{ margin: 0 }}>
                      <strong>Audio Tracks & Dubs:</strong>{" "}
                      {Array.isArray(show.dubbed) && show.dubbed.length
                        ? show.dubbed.join(" | ")
                        : "Not listed yet"}
                    </p>
                  )}
                  {activeTab === "Streaming platforms" && (
                    <p style={{ margin: 0 }}>
                      <strong>Streaming On:</strong>{" "}
                      {Array.isArray(show.platforms) && show.platforms.length
                        ? show.platforms.join(", ")
                        : "Not listed yet"}
                    </p>
                  )}
                </div>
              </div>
            </article>
          </div>
        </main>
      </div>
    </div>
  );
}
