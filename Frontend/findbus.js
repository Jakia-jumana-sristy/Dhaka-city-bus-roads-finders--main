const fromLocation = document.getElementById("fromLocation");
const toLocation = document.getElementById("toLocation");

const swapButton = document.getElementById("swapButton");
const clearButton = document.getElementById("clearButton");
const useLocationButton = document.getElementById("useLocationButton");

const busSearchForm = document.getElementById("busSearchForm");
const searchMessage = document.getElementById("searchMessage");

const resultsContainer = document.getElementById("resultsContainer");
const resultsDescription = document.getElementById("resultsDescription");
const resultsCount = document.getElementById("resultsCount");

const menuToggle = document.getElementById("menuToggle");
const navLinks = document.getElementById("navLinks");

let currentLocationCoordinates = null;

function normalizeStop(value) {
    return String(value || "")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
}

// Mobile Navigation
if (menuToggle && navLinks) {
    menuToggle.addEventListener("click", function () {
        const expanded = menuToggle.getAttribute("aria-expanded") === "true";
        navLinks.classList.toggle("show");
        menuToggle.setAttribute("aria-expanded", String(!expanded));
    });

    document.querySelectorAll(".nav-links a").forEach(function (link) {
        link.addEventListener("click", function () {
            navLinks.classList.remove("show");
            menuToggle.setAttribute("aria-expanded", "false");
        });
    });
}

// Swap Locations
if (swapButton) {
    swapButton.addEventListener("click", function () {
        const fromValue = fromLocation.value;
        const toValue = toLocation.value;

        fromLocation.value = toValue;
        toLocation.value = fromValue;

        searchMessage.textContent = "";
        searchMessage.style.color = "";

        // GPS coordinates are valid only for the original current location.
        if (fromValue === "My Current Location" || toValue === "My Current Location") {
            currentLocationCoordinates = null;
        }
    });
}

// Clear Search
if (clearButton) {
    clearButton.addEventListener("click", function () {
        fromLocation.value = "";
        toLocation.value = "";
        currentLocationCoordinates = null;

        searchMessage.textContent = "";
        searchMessage.style.color = "";

        resultsContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🚌</div>
                <h3>Find a Bus for Your Journey</h3>
                <p>Enter your starting point and destination to see matching bus options here.</p>
            </div>
        `;

        resultsDescription.textContent = "Search for a journey to see available buses.";
        resultsCount.textContent = "0 Buses";

        const demoNotice = document.getElementById("demoNotice");
        if (demoNotice) demoNotice.style.display = "none";

        fromLocation.focus();
    });
}

// Use Current Location (honest limitation: dataset has no verified stop coordinates)
if (useLocationButton) {
    useLocationButton.addEventListener("click", function () {
        currentLocationCoordinates = null;
        searchMessage.style.color = "#b45b4d";
        searchMessage.textContent = "GPS stop matching is unavailable because the current bus dataset has no verified stop coordinates. Choose a nearby stop name from the suggestions instead.";
        fromLocation.focus();
    });
}

// Search Bus Routes
if (busSearchForm) {
    busSearchForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        const from = fromLocation.value.trim();
        const to = toLocation.value.trim();

        searchMessage.style.color = "#b45b4d";

        if (!from || !to) {
            searchMessage.textContent = "Please enter both starting point and destination.";
            return;
        }

        if (normalizeStop(from) === normalizeStop(to)) {
            searchMessage.textContent = "Starting point and destination cannot be the same.";
            return;
        }

        if (normalizeStop(to) === normalizeStop("My Current Location")) {
            searchMessage.textContent = "Please enter your destination in the To Location field.";
            return;
        }

        if (normalizeStop(from) === normalizeStop("My Current Location")) {
            searchMessage.textContent = "The route dataset has no stop coordinates to match your current location. Enter a nearby stop name instead.";
            return;
        }

        searchMessage.style.color = "#299b7e";
        searchMessage.textContent = "Searching direct and connected bus routes...";
        const searchBtn = typeof busSearchForm.querySelector === "function"
            ? busSearchForm.querySelector(".search-button")
            : null;
        if (searchBtn) searchBtn.disabled = true;

        try {
            // The backend (/api/search) does the route finding, so the website
            // always shows exactly what the API returns.
            const result = await window.busApi.searchRoutes(from, to);

            if (result.notFound) {
                searchMessage.style.color = "#b45b4d";
                searchMessage.textContent = result.error + ". Check the stop name and try again.";
                displayResults([], from, to); // clear old results instead of leaving them on screen
                return;
            }

            const matchingJourneys = result.journeys.map(toDisplayJourney);

            searchMessage.textContent = "";
            searchMessage.style.color = "";
            displayResults(matchingJourneys, from, to);
        } catch (error) {
            console.error("Unable to search bus routes:", error);
            searchMessage.style.color = "#b45b4d";
            searchMessage.textContent = "Could not search bus routes on the backend. Check that the bus service is running and try again.";
        } finally {
            if (searchBtn) searchBtn.disabled = false;
        }
    });
}

// Convert one journey from the backend API into the shape displayResults() renders.
function toDisplayJourney(journey) {
    const legs = journey.legs.map(function (leg) {
        return {
            busName: leg.bus,
            routeName: leg.route,
            fromStop: leg.from,
            toStop: leg.to,
            stops: leg.stops.slice()
        };
    });

    return {
        busName: legs.map(function (leg) { return leg.busName; }).join(" → "),
        routeName: legs.map(function (leg) { return leg.routeName; }).join(" + "),
        fromStop: journey.path[0],
        toStop: journey.path[journey.path.length - 1],
        transfers: journey.totalTransfers,
        totalStops: journey.totalStops,
        stops: journey.path.slice(),
        legs: legs
    };
}

// Display Direct and Connected Bus Results
function displayResults(journeys, from, to) {
    resultsContainer.innerHTML = "";
    resultsDescription.textContent = "Showing journey options from " + from + " to " + to + ".";
    resultsCount.textContent = journeys.length + (journeys.length === 1 ? " Journey" : " Journeys");

    const routeNotice = document.getElementById("demoNotice");
    if (routeNotice) {
        routeNotice.textContent = "Routes are based on the supplied dataset. Reverse directions and current bus operations are not independently verified.";
        routeNotice.style.display = "block";
    }

    if (journeys.length === 0) {
        resultsContainer.innerHTML = `
            <div class="no-results">
                <div class="empty-icon">🔍</div>
                <h3>No Connected Bus Route Found</h3>
                <p>No journey was found between these stops in the route dataset. Check the stop names, or <a href="report.html">report a missing bus or stop</a>.</p>
            </div>
        `;
        return;
    }

    journeys.forEach(function (journey, journeyIndex) {
        const busCard = document.createElement("div");
        busCard.className = "bus-card";

        const legsHTML = journey.legs.map(function (leg, index) {
            const transferHTML = index < journey.legs.length - 1
                ? `<div class="transfer-notice">🔄 Change bus at ${escapeHTML(leg.toStop)}</div>`
                : "";

            const stopsHTML = leg.stops.map(function (stop, stopIndex) {
                return `<span>${escapeHTML(stop)}</span>${stopIndex < leg.stops.length - 1 ? '<span aria-hidden="true"> → </span>' : ""}`;
            }).join("");

            return `
                <div class="journey-leg">
                    <h4>🚌 ${escapeHTML(leg.busName)}</h4>
                    <p>Route: ${escapeHTML(leg.routeName)}</p>
                    <div class="route-point">
                        <small>BOARD AT</small>
                        <strong>${escapeHTML(leg.fromStop)}</strong>
                    </div>
                    <div class="route-middle">↓</div>
                    <div class="route-point">
                        <small>GET OFF AT</small>
                        <strong>${escapeHTML(leg.toStop)}</strong>
                    </div>
                    <p class="leg-stops"><strong>Stops:</strong> ${stopsHTML}</p>
                    ${transferHTML}
                </div>
            `;
        }).join("");

        const safeFrom = escapeHTML(journey.fromStop);
        const safeTo = escapeHTML(journey.toStop);

        busCard.innerHTML = `
            <div class="bus-card-top">
                <div class="bus-name-section">
                    <div class="bus-icon">🚌</div>
                    <div>
                        <h3>Journey Option ${journeyIndex + 1}</h3>
                        <p>${journey.transfers === 0 ? "Direct Journey" : journey.transfers + " Bus Transfer(s)"}</p>
                    </div>
                </div>
                <span class="demo-label">ROUTE OPTION</span>
            </div>

            <div class="bus-route-info">
                <div class="route-point">
                    <small>FROM</small>
                    <strong>${safeFrom}</strong>
                </div>
                <div class="route-middle">→</div>
                <div class="route-point">
                    <small>TO</small>
                    <strong>${safeTo}</strong>
                </div>
            </div>

            <div class="journey-summary">
                <p><strong>Total stops:</strong> ${journey.totalStops}</p>
                <p><strong>Bus changes:</strong> ${journey.transfers}</p>
                <p><strong>Bus services:</strong> ${escapeHTML(journey.busName)}</p>
            </div>

            <div class="journey-details">
                <h4>Journey Details</h4>
                ${legsHTML}
            </div>

            <div class="bus-card-bottom">
                <span class="bus-route-label">Routes: ${escapeHTML(journey.routeName)}</span>
                <button class="view-route-button" data-from="${safeFrom}" data-to="${safeTo}">
                    View Route →
                </button>
            </div>
        `;

        resultsContainer.appendChild(busCard);
    });
}

// Escape dynamic text before inserting it into HTML.
function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };
        return entities[character];
    });
}

// View the overall origin and destination in Google Maps.
// Google Maps may choose its own transit itinerary; it is not guaranteed
// to follow the exact bus legs calculated by this local dataset.
resultsContainer.addEventListener("click", function (event) {
    const button = event.target.closest(".view-route-button");
    if (!button) return;

    const from = button.dataset.from;
    const to = button.dataset.to;

    const origin = from === "My Current Location" && currentLocationCoordinates
        ? currentLocationCoordinates.latitude + "," + currentLocationCoordinates.longitude
        : from + ", Dhaka, Bangladesh";

    const destination = to + ", Dhaka, Bangladesh";
    const googleMapsURL = "https://www.google.com/maps/dir/?api=1" +
        "&origin=" + encodeURIComponent(origin) +
        "&destination=" + encodeURIComponent(destination) +
        "&travelmode=transit";

    window.open(googleMapsURL, "_blank", "noopener");
});

// Reset Message When Typing
fromLocation.addEventListener("input", function () {
    searchMessage.textContent = "";
    searchMessage.style.color = "";
    currentLocationCoordinates = null;
});

toLocation.addEventListener("input", function () {
    searchMessage.textContent = "";
    searchMessage.style.color = "";
});

// Current Year in Footer
const currentYearElement = document.getElementById("currentYear");
if (currentYearElement) {
    currentYearElement.textContent = new Date().getFullYear();
}
