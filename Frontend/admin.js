// Admin dashboard: cookie-based session -> Reports, Buses & Routes, Stops, and Audit Log.

const loginView = document.getElementById("loginView");
const dashboardView = document.getElementById("dashboardView");
const loginForm = document.getElementById("loginForm");
const adminUsername = document.getElementById("adminUsername");
const adminPassword = document.getElementById("adminPassword");
const loginMessage = document.getElementById("loginMessage");
const loginSubmit = document.getElementById("loginSubmit");

const sessionInfo = document.getElementById("sessionInfo");
const dataSourceBadge = document.getElementById("dataSourceBadge");
const dashboardMessage = document.getElementById("dashboardMessage");
const refreshAllButton = document.getElementById("refreshAllButton");
const logoutButton = document.getElementById("logoutButton");

// Tabs
const tabButtons = document.querySelectorAll(".tab-button");
const tabPanels = document.querySelectorAll(".tab-panel");

// Reports elements
const reportRows = document.getElementById("reportRows");
const reportTotal = document.getElementById("reportTotal");
const reportStatusFilter = document.getElementById("reportStatusFilter");
const reportsEmptyState = document.getElementById("reportsEmptyState");

// Buses & Routes elements
const busForm = document.getElementById("busForm");
const busFormTitle = document.getElementById("busFormTitle");
const editingBusId = document.getElementById("editingBusId");
const busIdInput = document.getElementById("busIdInput");
const busNameInput = document.getElementById("busNameInput");
const busSourceInput = document.getElementById("busSourceInput");
const busFormMessage = document.getElementById("busFormMessage");
const busSubmitBtn = document.getElementById("busSubmitBtn");
const busCancelEditBtn = document.getElementById("busCancelEditBtn");

const routeForm = document.getElementById("routeForm");
const routeFormTitle = document.getElementById("routeFormTitle");
const editingRouteId = document.getElementById("editingRouteId");
const routeBusSelect = document.getElementById("routeBusSelect");
const routeIdInput = document.getElementById("routeIdInput");
const routeNameInput = document.getElementById("routeNameInput");
const routeStopsInput = document.getElementById("routeStopsInput");
const routeFormMessage = document.getElementById("routeFormMessage");
const routeSubmitBtn = document.getElementById("routeSubmitBtn");
const routeCancelEditBtn = document.getElementById("routeCancelEditBtn");
const busTotal = document.getElementById("busTotal");
const busesList = document.getElementById("busesList");

// Stops elements
const stopForm = document.getElementById("stopForm");
const stopFormTitle = document.getElementById("stopFormTitle");
const editingStopId = document.getElementById("editingStopId");
const stopNameInput = document.getElementById("stopNameInput");
const stopFormMessage = document.getElementById("stopFormMessage");
const stopSubmitBtn = document.getElementById("stopSubmitBtn");
const stopCancelEditBtn = document.getElementById("stopCancelEditBtn");
const stopFilterInput = document.getElementById("stopFilterInput");
const stopTotal = document.getElementById("stopTotal");
const stopRows = document.getElementById("stopRows");

// Audit elements
const auditTotal = document.getElementById("auditTotal");
const auditRows = document.getElementById("auditRows");
const auditEmptyState = document.getElementById("auditEmptyState");

// Modal elements
const confirmModal = document.getElementById("confirmModal");
const confirmTitle = document.getElementById("confirmTitle");
const confirmBody = document.getElementById("confirmBody");
const confirmCancelBtn = document.getElementById("confirmCancelBtn");
const confirmProceedBtn = document.getElementById("confirmProceedBtn");

const CATEGORY_LABELS = {
    wrong_route: "Wrong stop order / route",
    missing_stop: "Missing stop",
    missing_bus: "Missing bus / service",
    service_issue: "Changed service info",
    other: "Other"
};

const STATUSES = ["pending", "under_review", "resolved", "dismissed"];

let cachedBuses = [];
let cachedStops = [];

function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
        const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
        return entities[character];
    });
}

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString();
}

function setMessage(el, text, isSuccess) {
    el.textContent = text;
    el.classList.toggle("success", Boolean(isSuccess));
}

function showLogin() {
    loginView.hidden = false;
    dashboardView.hidden = true;
}

function showDashboard(session) {
    loginView.hidden = true;
    dashboardView.hidden = false;
    if (session && session.username) {
        sessionInfo.textContent = "Signed in as " + session.username;
    }
    if (session && session.dataSource) {
        dataSourceBadge.textContent = "data source: " + session.dataSource;
    }
}

function handleExpiredSession() {
    showLogin();
    setMessage(loginMessage, "Your session expired or ended. Please sign in again.", false);
}

// ---- Confirmation Modal ----

let pendingConfirmAction = null;

function openConfirmModal(title, message, proceedLabel, onConfirm) {
    confirmTitle.textContent = title;
    confirmBody.textContent = message;
    confirmProceedBtn.textContent = proceedLabel || "Confirm";
    pendingConfirmAction = onConfirm;
    confirmModal.hidden = false;
    confirmProceedBtn.focus();
}

function closeConfirmModal() {
    confirmModal.hidden = true;
    pendingConfirmAction = null;
}

confirmCancelBtn.addEventListener("click", closeConfirmModal);
confirmModal.addEventListener("click", function (event) {
    if (event.target === confirmModal) closeConfirmModal();
});
document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !confirmModal.hidden) closeConfirmModal();
});
confirmProceedBtn.addEventListener("click", async function () {
    const action = pendingConfirmAction;
    closeConfirmModal();
    if (action) await action();
});

// ---- Tabs ----

function switchTab(tabName) {
    tabButtons.forEach(function (btn) {
        const active = btn.dataset.tab === tabName;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
    });
    tabPanels.forEach(function (panel) {
        panel.hidden = panel.id !== "tab-" + tabName;
    });
}

tabButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
        switchTab(btn.dataset.tab);
    });
});

// ---- Reports Tab ----

function statusOptions(current) {
    return STATUSES.map(function (status) {
        const selected = status === current ? " selected" : "";
        const label = status.replace("_", " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
        return `<option value="${status}"${selected}>${label}</option>`;
    }).join("");
}

function renderReports(reports) {
    reportRows.innerHTML = "";
    reportTotal.textContent = reports.length + (reports.length === 1 ? " report" : " reports");
    reportsEmptyState.hidden = reports.length > 0;

    reports.forEach(function (report) {
        const row = document.createElement("tr");
        const targetParts = [];
        if (report.busId) targetParts.push("Bus: " + report.busId);
        if (report.routeId) targetParts.push("Route: " + report.routeId);
        if (report.stopName) targetParts.push("Stop: " + report.stopName);

        const reviewMeta = report.reviewedBy
            ? `<div class="meta-line">Reviewed by ${escapeHTML(report.reviewedBy)}<br>${escapeHTML(formatDate(report.reviewedAt))}</div>`
            : `<div class="meta-line">Not reviewed yet</div>`;

        row.innerHTML = `
            <td>#${escapeHTML(report.id)}</td>
            <td>
                <strong>${escapeHTML(report.name)}</strong>
                <div class="meta-line">${escapeHTML(formatDate(report.createdAt))}</div>
            </td>
            <td>
                <strong>${escapeHTML(CATEGORY_LABELS[report.category] || report.category)}</strong>
                ${targetParts.length ? `<div class="meta-line">${escapeHTML(targetParts.join(" • "))}</div>` : ""}
            </td>
            <td class="description-cell">${escapeHTML(report.description)}</td>
            <td>${report.contact ? escapeHTML(report.contact) : '<span class="muted">—</span>'}</td>
            <td>
                <span class="status-badge ${escapeHTML(report.status)}">${escapeHTML(String(report.status).replace("_", " "))}</span>
                ${report.adminNote ? `<div class="meta-line">Note: ${escapeHTML(report.adminNote)}</div>` : ""}
                ${reviewMeta}
            </td>
            <td>
                <div class="row-controls">
                    <select class="status-select" aria-label="Status for report ${escapeHTML(report.id)}">
                        ${statusOptions(report.status)}
                    </select>
                    <input type="text" class="note-input" maxlength="500"
                           placeholder="Review note (optional)"
                           value="${escapeHTML(report.adminNote || "")}">
                    <button type="button" class="save-button">Save Update</button>
                </div>
            </td>
        `;

        const select = row.querySelector(".status-select");
        const note = row.querySelector(".note-input");
        const save = row.querySelector(".save-button");

        save.addEventListener("click", async function () {
            save.disabled = true;
            setMessage(dashboardMessage, "Saving report #" + report.id + "…", true);

            try {
                await window.busApi.adminUpdateReport(report.id, {
                    status: select.value,
                    adminNote: note.value.trim()
                });
                setMessage(dashboardMessage, "Report #" + report.id + " updated.", true);
                await Promise.all([loadReports(), loadAuditLogs()]);
            } catch (error) {
                save.disabled = false;
                if (error.status === 401) handleExpiredSession();
                else setMessage(dashboardMessage, error.message || "Could not update the report.", false);
            }
        });

        reportRows.appendChild(row);
    });
}

async function loadReports() {
    try {
        const data = await window.busApi.adminListReports(reportStatusFilter.value);
        renderReports(data.reports);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(dashboardMessage, error.message || "Could not load reports.", false);
    }
}

reportStatusFilter.addEventListener("change", loadReports);

// ---- Buses & Routes Tab ----

function resetBusForm() {
    editingBusId.value = "";
    busIdInput.value = "";
    busIdInput.disabled = false;
    busNameInput.value = "";
    busSourceInput.value = "";
    busFormTitle.textContent = "Add New Bus";
    busSubmitBtn.textContent = "Add Bus";
    busCancelEditBtn.hidden = true;
    setMessage(busFormMessage, "", false);
}

function startEditBus(bus) {
    editingBusId.value = bus.bus_id;
    busIdInput.value = bus.bus_id;
    busIdInput.disabled = true;
    busNameInput.value = bus.bus_name || "";
    busSourceInput.value = bus.source_name || "";
    busFormTitle.textContent = "Edit Bus (" + bus.bus_id + ")";
    busSubmitBtn.textContent = "Update Bus";
    busCancelEditBtn.hidden = false;
    setMessage(busFormMessage, "", false);
    busNameInput.focus();
}

function resetRouteForm() {
    editingRouteId.value = "";
    routeIdInput.value = "";
    routeIdInput.disabled = false;
    routeNameInput.value = "";
    routeStopsInput.value = "";
    routeFormTitle.textContent = "Add Route to Bus";
    routeSubmitBtn.textContent = "Save Route";
    routeCancelEditBtn.hidden = true;
    setMessage(routeFormMessage, "", false);
}

function startEditRoute(bus, route) {
    editingRouteId.value = route.route_id;
    routeBusSelect.value = bus.bus_id;
    routeIdInput.value = route.route_id;
    routeIdInput.disabled = true;
    routeNameInput.value = route.route_name || "";
    routeStopsInput.value = (route.stop_names || []).join("\n");
    routeFormTitle.textContent = "Edit Route (" + route.route_id + ")";
    routeSubmitBtn.textContent = "Update Route";
    routeCancelEditBtn.hidden = false;
    setMessage(routeFormMessage, "", false);
    routeNameInput.focus();
}

function populateBusSelect(buses) {
    const previous = routeBusSelect.value;
    routeBusSelect.innerHTML = '<option value="">Choose a bus…</option>';
    buses.forEach(function (bus) {
        const opt = document.createElement("option");
        opt.value = bus.bus_id;
        opt.textContent = bus.bus_name + " (" + bus.bus_id + ")";
        routeBusSelect.appendChild(opt);
    });
    if (previous && buses.some(function (b) { return b.bus_id === previous; })) {
        routeBusSelect.value = previous;
    }
}

function renderBuses(buses) {
    cachedBuses = buses;
    populateBusSelect(buses);
    const totalRoutes = buses.reduce(function (sum, b) { return sum + (b.routes || []).length; }, 0);
    busTotal.textContent = buses.length + " buses, " + totalRoutes + " routes";
    busesList.innerHTML = "";

    if (buses.length === 0) {
        busesList.innerHTML = '<div class="empty-state"><h3>No buses listed</h3><p>Use the form above to add a bus service.</p></div>';
        return;
    }

    buses.forEach(function (bus) {
        const card = document.createElement("article");
        card.className = "bus-admin-card";
        const routes = bus.routes || [];

        const routesHtml = routes.length === 0
            ? '<p class="muted-sub">No routes assigned yet.</p>'
            : routes.map(function (route) {
                const stopsChips = (route.stop_names || []).map(function (stop, idx) {
                    return `<span class="mini-chip">${idx + 1}. ${escapeHTML(stop)}</span>`;
                }).join("");
                return `
                    <div class="route-item">
                        <div class="route-item-top">
                            <div>
                                <strong>${escapeHTML(route.route_name)}</strong>
                                <span class="muted">(${escapeHTML(route.route_id)} • ${(route.stop_names || []).length} stops)</span>
                            </div>
                            <div class="action-strip">
                                <button type="button" class="tool-button small edit-route-btn" data-route-id="${escapeHTML(route.route_id)}">Edit Route</button>
                                <button type="button" class="tool-button small danger-outline delete-route-btn" data-route-id="${escapeHTML(route.route_id)}">Delete Route</button>
                            </div>
                        </div>
                        <div class="route-stops-chips">${stopsChips}</div>
                    </div>
                `;
            }).join("");

        card.innerHTML = `
            <div class="bus-admin-header">
                <div>
                    <h4>🚌 ${escapeHTML(bus.bus_name)} <span class="muted">(${escapeHTML(bus.bus_id)})</span></h4>
                    <p>Operator/Source: ${escapeHTML(bus.source_name || "—")} • ${routes.length} route(s)</p>
                </div>
                <div class="action-strip">
                    <button type="button" class="tool-button small edit-bus-btn">Edit Bus</button>
                    <button type="button" class="tool-button small danger-outline delete-bus-btn">Delete Bus</button>
                </div>
            </div>
            ${routesHtml}
        `;

        card.querySelector(".edit-bus-btn").addEventListener("click", function () {
            startEditBus(bus);
        });

        card.querySelector(".delete-bus-btn").addEventListener("click", function () {
            const hasRoutes = routes.length > 0;
            const warning = hasRoutes
                ? `Bus "${bus.bus_name}" (${bus.bus_id}) currently has ${routes.length} route(s). Deleting it will permanently remove the bus and all its routes (stops themselves remain in the Stops directory). Continue?`
                : `Are you sure you want to delete bus "${bus.bus_name}" (${bus.bus_id})?`;
            openConfirmModal("Delete Bus", warning, hasRoutes ? "Delete Bus & Routes" : "Delete Bus", async function () {
                try {
                    await window.busApi.adminDeleteBus(bus.bus_id, hasRoutes);
                    setMessage(dashboardMessage, "Deleted bus " + bus.bus_name + ".", true);
                    if (editingBusId.value === bus.bus_id) resetBusForm();
                    await Promise.all([loadBuses(), loadStops(), loadAuditLogs()]);
                } catch (error) {
                    if (error.status === 401) handleExpiredSession();
                    else setMessage(dashboardMessage, error.message || "Could not delete bus.", false);
                }
            });
        });

        card.querySelectorAll(".edit-route-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const route = routes.find(function (r) { return r.route_id === btn.dataset.routeId; });
                if (route) startEditRoute(bus, route);
            });
        });

        card.querySelectorAll(".delete-route-btn").forEach(function (btn) {
            btn.addEventListener("click", function () {
                const route = routes.find(function (r) { return r.route_id === btn.dataset.routeId; });
                if (!route) return;
                openConfirmModal(
                    "Delete Route",
                    `Delete route "${route.route_name}" (${route.route_id}) from ${bus.bus_name}? Stops will remain intact for other routes.`,
                    "Delete Route",
                    async function () {
                        try {
                            await window.busApi.adminDeleteRoute(route.route_id);
                            setMessage(dashboardMessage, "Deleted route " + route.route_id + ".", true);
                            if (editingRouteId.value === route.route_id) resetRouteForm();
                            await Promise.all([loadBuses(), loadStops(), loadAuditLogs()]);
                        } catch (error) {
                            if (error.status === 401) handleExpiredSession();
                            else setMessage(dashboardMessage, error.message || "Could not delete route.", false);
                        }
                    }
                );
            });
        });

        busesList.appendChild(card);
    });
}

async function loadBuses() {
    try {
        const data = await window.busApi.adminListBuses();
        renderBuses(data.buses || []);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(dashboardMessage, error.message || "Could not load buses.", false);
    }
}

busCancelEditBtn.addEventListener("click", resetBusForm);
routeCancelEditBtn.addEventListener("click", resetRouteForm);

busForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const isEdit = Boolean(editingBusId.value);
    const busId = busIdInput.value.trim();
    const busName = busNameInput.value.trim();
    const sourceName = busSourceInput.value.trim();

    if (busId && !isEdit && !/^[A-Za-z0-9_-]{2,20}$/.test(busId)) {
        setMessage(busFormMessage, "Bus ID must be 2 to 20 letters, numbers, hyphens, or underscores.", false);
        return;
    }
    if (busName.length < 2 || busName.length > 100) {
        setMessage(busFormMessage, "Bus name must be between 2 and 100 characters.", false);
        return;
    }

    busSubmitBtn.disabled = true;
    setMessage(busFormMessage, "Saving bus…", true);
    try {
        if (isEdit) {
            await window.busApi.adminUpdateBus(editingBusId.value, { bus_name: busName, source_name: sourceName });
            setMessage(dashboardMessage, "Bus updated.", true);
        } else {
            await window.busApi.adminCreateBus({ bus_id: busId || undefined, bus_name: busName, source_name: sourceName });
            setMessage(dashboardMessage, "Bus added.", true);
        }
        resetBusForm();
        await Promise.all([loadBuses(), loadAuditLogs()]);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(busFormMessage, error.message || "Could not save bus.", false);
    } finally {
        busSubmitBtn.disabled = false;
    }
});

routeForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const isEdit = Boolean(editingRouteId.value);
    const busId = routeBusSelect.value;
    const routeId = routeIdInput.value.trim();
    const routeName = routeNameInput.value.trim();
    const rawStops = routeStopsInput.value
        .split(/\r?\n|,/)
        .map(function (s) { return s.trim().replace(/\s+/g, " "); })
        .filter(Boolean);

    if (!busId) {
        setMessage(routeFormMessage, "Select a bus first.", false);
        return;
    }
    if (routeName.length < 3 || routeName.length > 150) {
        setMessage(routeFormMessage, "Route name must be between 3 and 150 characters.", false);
        return;
    }
    if (rawStops.length < 2) {
        setMessage(routeFormMessage, "Enter at least 2 stops (separated by new lines or commas).", false);
        return;
    }
    for (let i = 1; i < rawStops.length; i++) {
        if (rawStops[i].toLowerCase() === rawStops[i - 1].toLowerCase()) {
            setMessage(routeFormMessage, `Stop "${rawStops[i]}" cannot appear twice in a row.`, false);
            return;
        }
    }

    routeSubmitBtn.disabled = true;
    setMessage(routeFormMessage, "Saving route…", true);
    try {
        const payload = {
            bus_id: busId,
            route_name: routeName,
            stop_names: rawStops
        };
        if (isEdit) {
            await window.busApi.adminUpdateRoute(editingRouteId.value, payload);
            setMessage(dashboardMessage, "Route updated.", true);
        } else {
            if (routeId) payload.route_id = routeId;
            await window.busApi.adminCreateRoute(payload);
            setMessage(dashboardMessage, "Route added.", true);
        }
        resetRouteForm();
        await Promise.all([loadBuses(), loadStops(), loadAuditLogs()]);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(routeFormMessage, error.message || "Could not save route.", false);
    } finally {
        routeSubmitBtn.disabled = false;
    }
});

// ---- Stops Tab ----

function resetStopForm() {
    editingStopId.value = "";
    stopNameInput.value = "";
    stopFormTitle.textContent = "Add New Stop";
    stopSubmitBtn.textContent = "Add Stop";
    stopCancelEditBtn.hidden = true;
    setMessage(stopFormMessage, "", false);
}

function startEditStop(stop) {
    editingStopId.value = String(stop.id);
    stopNameInput.value = stop.name_en;
    stopFormTitle.textContent = "Rename Stop (#" + stop.id + ")";
    stopSubmitBtn.textContent = "Update Stop";
    stopCancelEditBtn.hidden = false;
    setMessage(stopFormMessage, "", false);
    stopNameInput.focus();
}

function renderStops(stops) {
    const query = stopFilterInput.value.trim().toLowerCase();
    const filtered = query
        ? stops.filter(function (s) { return s.name_en.toLowerCase().includes(query); })
        : stops;

    stopTotal.textContent = filtered.length + " of " + stops.length + " stops";
    stopRows.innerHTML = "";

    if (filtered.length === 0) {
        stopRows.innerHTML = '<tr><td colspan="4" class="muted">No stops match that filter.</td></tr>';
        return;
    }

    filtered.forEach(function (stop) {
        const row = document.createElement("tr");
        const usedRoutes = (stop.routes || []).map(function (r) { return r.route_id; }).join(", ");
        const inUse = Number(stop.route_count) > 0;

        row.innerHTML = `
            <td>#${escapeHTML(stop.id)}</td>
            <td><strong>${escapeHTML(stop.name_en)}</strong></td>
            <td>
                ${inUse
                    ? `<span>${escapeHTML(stop.route_count)} route(s)</span><div class="meta-line">${escapeHTML(usedRoutes)}</div>`
                    : '<span class="muted">Unused (0 routes)</span>'}
            </td>
            <td>
                <div class="action-strip">
                    <button type="button" class="tool-button small edit-stop-btn">Rename</button>
                    <button type="button" class="tool-button small danger-outline delete-stop-btn"
                            ${inUse ? 'title="Remove stop from all routes before deleting"' : ""}>
                        Delete
                    </button>
                </div>
            </td>
        `;

        row.querySelector(".edit-stop-btn").addEventListener("click", function () {
            startEditStop(stop);
        });

        row.querySelector(".delete-stop-btn").addEventListener("click", function () {
            if (inUse) {
                setMessage(
                    dashboardMessage,
                    `Cannot delete "${stop.name_en}" because it is used by ${stop.route_count} route(s): ${usedRoutes}. Edit those routes first to preserve route integrity.`,
                    false
                );
                return;
            }
            openConfirmModal(
                "Delete Stop",
                `Delete unused stop "${stop.name_en}"?`,
                "Delete Stop",
                async function () {
                    try {
                        await window.busApi.adminDeleteStop(stop.id);
                        setMessage(dashboardMessage, `Deleted stop "${stop.name_en}".`, true);
                        if (editingStopId.value === String(stop.id)) resetStopForm();
                        await Promise.all([loadStops(), loadAuditLogs()]);
                    } catch (error) {
                        if (error.status === 401) handleExpiredSession();
                        else setMessage(dashboardMessage, error.message || "Could not delete stop.", false);
                    }
                }
            );
        });

        stopRows.appendChild(row);
    });
}

async function loadStops() {
    try {
        const data = await window.busApi.adminListStops();
        cachedStops = data.stops || [];
        renderStops(cachedStops);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(dashboardMessage, error.message || "Could not load stops.", false);
    }
}

stopFilterInput.addEventListener("input", function () {
    renderStops(cachedStops);
});

stopCancelEditBtn.addEventListener("click", resetStopForm);

stopForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const isEdit = Boolean(editingStopId.value);
    const nameEn = stopNameInput.value.trim().replace(/\s+/g, " ");

    if (nameEn.length < 2 || nameEn.length > 100) {
        setMessage(stopFormMessage, "Stop name must be between 2 and 100 characters.", false);
        return;
    }

    stopSubmitBtn.disabled = true;
    setMessage(stopFormMessage, "Saving stop…", true);
    try {
        if (isEdit) {
            await window.busApi.adminUpdateStop(editingStopId.value, { name_en: nameEn });
            setMessage(dashboardMessage, `Renamed stop to "${nameEn}".`, true);
        } else {
            await window.busApi.adminCreateStop({ name_en: nameEn });
            setMessage(dashboardMessage, `Added stop "${nameEn}".`, true);
        }
        resetStopForm();
        await Promise.all([loadStops(), loadBuses(), loadAuditLogs()]);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
        else setMessage(stopFormMessage, error.message || "Could not save stop.", false);
    } finally {
        stopSubmitBtn.disabled = false;
    }
});

// ---- Audit Log Tab ----

function renderAuditLogs(logs) {
    auditTotal.textContent = logs.length + " recent event(s)";
    auditRows.innerHTML = "";
    auditEmptyState.hidden = logs.length > 0;

    logs.forEach(function (entry) {
        const row = document.createElement("tr");
        row.innerHTML = `
            <td class="muted">${escapeHTML(formatDate(entry.createdAt))}</td>
            <td><strong>${escapeHTML(entry.actor)}</strong></td>
            <td><code>${escapeHTML(entry.action)}</code></td>
            <td>${escapeHTML(entry.entityType)}${entry.entityId ? ` #${escapeHTML(entry.entityId)}` : ""}</td>
            <td>${escapeHTML(entry.details || "—")}</td>
        `;
        auditRows.appendChild(row);
    });
}

async function loadAuditLogs() {
    try {
        const data = await window.busApi.adminListAuditLogs(60);
        renderAuditLogs(data.logs || []);
    } catch (error) {
        if (error.status === 401) handleExpiredSession();
    }
}

// ---- Auth & Boot ----

async function loadDashboardData() {
    await Promise.all([loadReports(), loadBuses(), loadStops(), loadAuditLogs()]);
}

loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const username = adminUsername.value.trim();
    const password = adminPassword.value;

    if (!username || !password) {
        setMessage(loginMessage, "Enter both username and password.", false);
        return;
    }

    loginSubmit.disabled = true;
    setMessage(loginMessage, "Signing in…", true);

    try {
        const data = await window.busApi.adminLogin(username, password);
        setMessage(loginMessage, "", false);
        const me = await window.busApi.adminMe().catch(function () {
            return { username: data.username || username };
        });
        showDashboard(me);
        setMessage(dashboardMessage, "Signed in as " + (me.username || username) + ".", true);
        await loadDashboardData();
    } catch (error) {
        setMessage(loginMessage, error.message || "Sign in failed. Please check your credentials.", false);
    } finally {
        loginSubmit.disabled = false;
        adminPassword.value = "";
    }
});

refreshAllButton.addEventListener("click", async function () {
    setMessage(dashboardMessage, "Refreshing data…", true);
    await loadDashboardData();
    setMessage(dashboardMessage, "Dashboard refreshed.", true);
});

logoutButton.addEventListener("click", async function () {
    try {
        await window.busApi.adminLogout();
    } catch (error) {
        // Ignore network errors on logout and return to login view
    }
    showLogin();
    setMessage(loginMessage, "You have been logged out.", true);
});

// Check HttpOnly cookie session on page load
(async function initAdmin() {
    try {
        const session = await window.busApi.adminMe();
        showDashboard(session);
        await loadDashboardData();
    } catch (error) {
        showLogin();
    }
})();
