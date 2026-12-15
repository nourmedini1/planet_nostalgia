const API_URL = "http://localhost:8080/api/cartoons";

const cartoonsGrid = document.getElementById("cartoonsGrid");
const cartoonForm = document.getElementById("cartoonForm");
const refreshBtn = document.getElementById("refreshBtn");
const alertBox = document.getElementById("alertBox");

function showAlert(message, type = "info") {
    alertBox.textContent = message;
    alertBox.className = `alert alert-${type}`;
}

function hideAlert() {
    alertBox.className = "alert d-none";
}

function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
        .replaceAll("&", "&")
        .replaceAll("<", "<")
        .replaceAll(">", ">")
        .replaceAll('"', """);
}

function renderCartoons(cartoons) {
    if (!cartoons.length) {
        cartoonsGrid.innerHTML = `
      <div class="col-12">
        <div class="alert alert-secondary mb-0">No cartoons found yet. Add one above!</div>
      </div>`;
        return;
    }

    cartoonsGrid.innerHTML = cartoons
        .map(
            (cartoon) => `
      <div class="col-sm-6 col-lg-4">
        <div class="card h-100 shadow-sm">
          <div class="card-body">
            <div class="d-flex justify-content-between align-items-start mb-2">
              <h3 class="h6 card-title mb-0">${escapeHtml(cartoon.titre)}</h3>
              <span class="badge text-bg-secondary">#${escapeHtml(cartoon.id)}</span>
            </div>
            <p class="card-text text-muted small mb-1">
              <strong>Studio:</strong> ${escapeHtml(cartoon.studio || "Unknown")}
            </p>
            <p class="card-text text-muted small mb-0">
              <strong>Year:</strong> ${escapeHtml(cartoon.anneeDebut ?? "N/A")}
            </p>
          </div>
        </div>
      </div>`
        )
        .join("");
}

async function loadCartoons() {
    hideAlert();
    try {
        const response = await fetch(API_URL);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        renderCartoons(data);
    } catch (error) {
        showAlert(`Could not load cartoons from ${API_URL} (${error.message}). Is spring-api running?`, "danger");
    }
}

cartoonForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideAlert();

    const payload = {
        titre: document.getElementById("titre").value.trim(),
        anneeDebut: document.getElementById("anneeDebut").value
            ? Number(document.getElementById("anneeDebut").value)
            : null,
        studio: document.getElementById("studio").value.trim() || null,
    };

    try {
        const response = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        cartoonForm.reset();
        showAlert("Cartoon saved to PostgreSQL!", "success");
        await loadCartoons();
    } catch (error) {
        showAlert(`Failed to save cartoon (${error.message}).`, "danger");
    }
});

refreshBtn.addEventListener("click", loadCartoons);

loadCartoons();