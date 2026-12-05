// Report page: input -> POST /api/reports -> database -> honest confirmation output.
const reportForm = document.getElementById("reportForm");
const reportName = document.getElementById("reportName");
const reportCategory = document.getElementById("reportCategory");
const reportBus = document.getElementById("reportBus");
const reportRoute = document.getElementById("reportRoute");
const reportStop = document.getElementById("reportStop");
const reportStopList = document.getElementById("reportStopList");
const reportDescription = document.getElementById("reportDescription");
const reportContact = document.getElementById("reportContact");
const reportMessage = document.getElementById("reportMessage");
const reportSubmit = document.getElementById("reportSubmit");
const descriptionCount = document.getElementById("descriptionCount");

const reportSuccess = document.getElementById("reportSuccess");
const reportSuccessText = document.getElementById("reportSuccessText");
const reportAgain = document.getElementById("reportAgain");

const CATEGORY_LABELS = {
    wrong_route: "Wrong stop order / route information",
    missing_stop: "Missing stop",
    missing_bus: "Missing bus / service",
    service_issue: "Changed service information",
    other: "Other"
};

let allBuses = [];

function setMessage(text, isSuccess) {
    reportMessage.textContent = text;
    reportMessage.classList.toggle("success", Boolean(isSuccess));
}

function clean(value) {
    return String(value || "").trim().replace(/\s+/g, " ");
}

function populateRoutesDropdown(selectedBusId) {
    const currentRoute = reportRoute.value;
    reportRoute.innerHTML = '<option value="">Not specific / unknown</option>';

    allBuses.forEach(function (bus) {
        if (selectedBusId && bus.bus_id !== selectedBusId) return;
        (bus.routes || []).forEach(function (route) {
            const opt = document.createElement("option");
            opt.value = route.route_id;
            opt.textContent = bus.bus_name + " — " + route.route_name + " (" + route.route_id + ")";
            reportRoute.appendChild(opt);
        });
    });

    if (currentRoute && Array.from(reportRoute.options).some(function (o) { return o.value === currentRoute; })) {
        reportRoute.value = currentRoute;
    }
}

async function loadReferenceData() {
    if (!window.busApi) return;
    try {
        const [buses, stops] = await Promise.all([
            window.busApi.getBuses(),
            window.busApi.getStops()
        ]);
        allBuses = buses;

        reportBus.innerHTML = '<option value="">Not specific / unknown</option>';
        buses.forEach(function (bus) {
            const opt = document.createElement("option");
            opt.value = bus.bus_id;
            opt.textContent = bus.bus_name + (bus.source_name && bus.source_name !== bus.bus_name ? " (" + bus.source_name + ")" : "");
            reportBus.appendChild(opt);
        });
        populateRoutesDropdown("");

        reportStopList.innerHTML = "";
        stops.forEach(function (stopName) {
            const opt = document.createElement("option");
            opt.value = stopName;
            reportStopList.appendChild(opt);
        });
    } catch (error) {
        console.warn("Reference bus/stop options unavailable:", error);
    }
}

reportBus.addEventListener("change", function () {
    populateRoutesDropdown(reportBus.value);
});

reportRoute.addEventListener("change", function () {
    const routeId = reportRoute.value;
    if (!routeId) return;
    for (let i = 0; i < allBuses.length; i++) {
        const bus = allBuses[i];
        if ((bus.routes || []).some(function (r) { return r.route_id === routeId; })) {
            reportBus.value = bus.bus_id;
            break;
        }
    }
});

// Client-side validation mirrors the server rules.
function validate() {
    const name = clean(reportName.value);
    const category = reportCategory.value;
    const description = reportDescription.value.trim();
    const contact = clean(reportContact.value);
    const stopName = clean(reportStop.value);

    if (name && (name.length < 2 || name.length > 80)) {
        return { error: "Name must be between 2 and 80 characters, or left blank." };
    }
    if (!CATEGORY_LABELS[category]) {
        return { error: "Please choose a report type." };
    }
    if (description.length < 10 || description.length > 1000) {
        return { error: "Description must be between 10 and 1000 characters." };
    }
    if (contact && (contact.length < 5 || contact.length > 120)) {
        return { error: "Contact must be 5 to 120 characters, or left blank." };
    }
    if (stopName.length > 100) {
        return { error: "Stop name must be 100 characters or fewer." };
    }

    return {
        value: {
            name: name || undefined,
            category: category,
            busId: reportBus.value || undefined,
            routeId: reportRoute.value || undefined,
            stopName: stopName || undefined,
            description: description,
            contact: contact || undefined
        }
    };
}

reportDescription.addEventListener("input", function () {
    descriptionCount.textContent = reportDescription.value.length;
});

reportForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const check = validate();
    if (check.error) {
        setMessage(check.error, false);
        return;
    }

    reportSubmit.disabled = true;
    const originalButtonHtml = reportSubmit.innerHTML;
    reportSubmit.textContent = "Submitting Report…";
    setMessage("Saving your report…", true);

    try {
        const result = await window.busApi.createReport(check.value);

        reportForm.hidden = true;
        reportSuccess.hidden = false;
        const statusLabel = String(result.report.status || "pending").replace("_", " ");
        reportSuccessText.textContent =
            "Your report (#" + result.report.id + ") has been saved with status “" +
            statusLabel + "”. Thank you for helping keep Dhaka bus data accurate.";

        reportSuccess.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
        console.error("Unable to submit report:", error);
        setMessage(error.message || "Could not save the report. Please try again.", false);
    } finally {
        reportSubmit.disabled = false;
        reportSubmit.innerHTML = originalButtonHtml;
    }
});

reportAgain.addEventListener("click", function () {
    reportForm.reset();
    populateRoutesDropdown("");
    descriptionCount.textContent = "0";
    setMessage("", false);
    reportSuccess.hidden = true;
    reportForm.hidden = false;
    reportCategory.focus();
});

loadReferenceData();
