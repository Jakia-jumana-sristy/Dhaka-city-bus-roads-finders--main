let allRoutes = [];

const routesContainer = document.getElementById("routesContainer");
const routeSearch = document.getElementById("routeSearch");
const clearSearch = document.getElementById("clearSearch");
const routeCount = document.getElementById("routeCount");
const noResults = document.getElementById("noResults");
const routeLoadStatus = document.getElementById("routeLoadStatus");

function displayRoutes(routes) {
    routesContainer.innerHTML = "";

    routeCount.textContent = routes.length;

    if (routes.length === 0) {
        noResults.classList.add("show");
        return;
    }

    noResults.classList.remove("show");

    routes.forEach(function (route) {
        const stops = route.stops || [];
        const firstStop = stops[0];
        const lastStop = stops[stops.length - 1];

        const stopsHTML = stops.map(function (stop) {
            return `<span class="stop-chip">${escapeHTML(stop)}</span>`;
        }).join("");

        const routeCard = document.createElement("div");
        routeCard.className = "route-card";

        routeCard.innerHTML = `
            <div class="route-card-header">
                <div>
                    <h3 class="bus-name">${escapeHTML(route.bus_name || "Bus service")}</h3>
                    <p class="route-name">${escapeHTML(route.route_name || "Route")}</p>
                </div>
                <span class="demo-tag">LISTED</span>
            </div>

            <div class="route-line">
                <span class="route-point start">${escapeHTML(firstStop)}</span>
                <span class="route-dash"></span>
                <span class="route-point end">${escapeHTML(lastStop)}</span>
            </div>

            <div class="stops-heading">
                <span>Route Stops</span>
                <span class="stops-count">${stops.length} stops</span>
            </div>

            <div class="stops-list">
                ${stopsHTML}
            </div>

            <div class="route-card-footer">
                <p>Listed in supplied route dataset</p>
                <a
                    class="map-button"
                    href="${getMapLink(stops)}"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    View Map ↗
                </a>
            </div>
        `;

        routesContainer.appendChild(routeCard);
    });
}

function showNoResultsMessage(title, message) {
    noResults.querySelector("h3").textContent = title;
    noResults.querySelector("p").textContent = message;
    noResults.classList.add("show");
}

// Search runs on the BACKEND (/api/buses/search) so the same query gives the
// same result to every visitor. Short queries just show the full list again.
function runSearch() {
    const query = routeSearch.value.trim();

    if (query.length < 2) {
        routeLoadStatus.textContent = allRoutes.length + " routes loaded.";
        displayRoutes(allRoutes);
        return;
    }

    routeLoadStatus.textContent = "Searching on the server…";

    window.busApi.searchBuses(query)
        .then(function (data) {
            routeLoadStatus.textContent = data.total + (data.total === 1 ? " route" : " routes") + " matched “" + query + "”.";
            displayRoutes(data.results);
        })
        .catch(function (error) {
            console.error("Unable to search bus routes:", error);
            routeLoadStatus.textContent = "Search failed. Check that the backend is running and try again.";
            displayRoutes([]);
            showNoResultsMessage("Search unavailable", "The backend did not answer the search. Refresh this page after the service is running.");
        });
}

let searchTimer = null;

function scheduleSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 250);
}

function getMapLink(stops) {
    if (!stops || stops.length === 0) {
        return "https://www.google.com/maps";
    }

    const origin = encodeURIComponent(stops[0] + ", Dhaka, Bangladesh");
    const destination = encodeURIComponent(
        stops[stops.length - 1] + ", Dhaka, Bangladesh"
    );

    return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=transit`;
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
        const characters = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        };

        return characters[character];
    });
}

routeSearch.addEventListener("input", scheduleSearch);

clearSearch.addEventListener("click", function () {
    routeSearch.value = "";
    runSearch();
    routeSearch.focus();
});

const menuToggle = document.getElementById("menuToggle");
const navLinks = document.getElementById("navLinks");

if (menuToggle && navLinks) {
    menuToggle.addEventListener("click", function () {
        navLinks.classList.toggle("show");
    });
}

const currentYearElement = document.getElementById("currentYear");
if (currentYearElement) {
    currentYearElement.textContent = new Date().getFullYear();
}

window.busApi.getRoutes()
    .then(function (routes) {
        allRoutes = routes;
        routeLoadStatus.textContent = routes.length + " routes loaded.";
        displayRoutes(allRoutes);
    })
    .catch(function (error) {
        console.error("Unable to load bus routes:", error);
        routeLoadStatus.textContent = "Could not load routes from the backend. Check that the bus service is running.";
        showNoResultsMessage("Routes are unavailable", "The backend did not return route data. Refresh this page after the service is running.");
    });
