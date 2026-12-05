(function () {
    function getApiBase() {
        // 1) Explicit setting from config.js (used after deployment).
        if (window.BUS_API_BASE) {
            return String(window.BUS_API_BASE).replace(/\/+$/, "");
        }

        const host = window.location.hostname;
        const protocol = window.location.protocol;

        // 2) GitHub Codespaces: xxx-3000.app.github.dev -> xxx-8000.app.github.dev
        if (host.endsWith(".app.github.dev")) {
            return protocol + "//" + host.replace(/-\d+\./, "-8000.") + "/api";
        }

        // 3) Local development: backend runs on port 8000.
        if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") {
            return protocol + "//" + host + ":8000/api";
        }

        // 4) Deployed site without config.js: same-origin /api (e.g. via Vercel rewrites).
        return "/api";
    }

    const apiBase = getApiBase();

    // Shared fetch helper. Sends HttpOnly session cookies (credentials: "include"),
    // resolves the parsed JSON body, and throws an Error carrying server details on failure.
    async function request(path, options) {
        const opts = Object.assign({ credentials: "include" }, options || {});
        const response = await fetch(apiBase + path, opts);

        let data = null;
        try {
            data = await response.json();
        } catch (error) {
            data = null;
        }

        if (!response.ok) {
            const message = data && (data.error || data.message);
            const httpError = new Error(message || ("Request failed with HTTP " + response.status + "."));
            httpError.status = response.status;
            httpError.body = data;
            throw httpError;
        }

        return data;
    }

    function get(path) {
        return request(path);
    }

    function send(method, path, body, token) {
        const headers = { "Content-Type": "application/json" };
        if (token) {
            headers.Authorization = "Bearer " + token;
        }
        return request(path, {
            method: method,
            headers: headers,
            body: body !== undefined ? JSON.stringify(body) : undefined
        });
    }

    // ---- Buses, routes, stops (catalog) ----

    async function getBuses() {
        const data = await get("/buses");
        if (!data.success || !Array.isArray(data.buses)) {
            throw new Error("Bus service returned an unexpected response.");
        }
        return data.buses;
    }

    async function getStops() {
        const data = await get("/stops");
        if (!data.success || !Array.isArray(data.stops)) {
            throw new Error("Stop service returned an unexpected response.");
        }
        return data.stops;
    }

    async function getRoutes() {
        const data = await get("/routes");
        if (!data.success || !Array.isArray(data.routes)) {
            throw new Error("Route service returned an unexpected response.");
        }
        return data.routes;
    }

    async function searchBuses(query) {
        const data = await get("/buses/search?q=" + encodeURIComponent(query));
        if (!data.success || !Array.isArray(data.results)) {
            throw new Error("Bus search returned an unexpected response.");
        }
        return data;
    }

    // ---- Feature 1: journey search ----

    async function searchRoutes(start, end) {
        const url = "/search?start=" + encodeURIComponent(start) +
            "&end=" + encodeURIComponent(end);

        let data = null;
        try {
            data = await get(url);
        } catch (error) {
            if (error.status === 404 && error.body && error.body.error) {
                return { journeys: [], error: error.body.error, notFound: true };
            }
            throw error;
        }

        if (!data || !Array.isArray(data.journeys)) {
            throw new Error("Route search returned an unexpected response.");
        }

        return data;
    }

    // ---- Feature 3: customer reports ----

    async function createReport(payload) {
        return send("POST", "/reports", payload);
    }

    // ---- Feature 4 & Admin CRUD ----

    async function adminLogin(username, password) {
        const data = await send("POST", "/admin/login", { username: username, password: password });
        if (!data.success) {
            throw new Error("Admin login returned an unexpected response.");
        }
        return data;
    }

    async function adminLogout() {
        return send("POST", "/admin/logout");
    }

    async function adminMe() {
        return get("/admin/me");
    }

    async function adminListReports(statusOrToken, maybeStatus) {
        let status = "";
        let token = "";
        if (typeof statusOrToken === "string" && statusOrToken.includes(".")) {
            token = statusOrToken;
            status = maybeStatus || "";
        } else {
            status = statusOrToken || "";
        }
        const qs = status ? ("?status=" + encodeURIComponent(status)) : "";
        const headers = token ? { Authorization: "Bearer " + token } : undefined;
        const data = await request("/admin/reports" + qs, headers ? { headers: headers } : undefined);
        if (!data.success || !Array.isArray(data.reports)) {
            throw new Error("Report list returned an unexpected response.");
        }
        return data;
    }

    async function adminUpdateReport(idOrToken, payloadOrId, maybePayload) {
        let id;
        let payload;
        let token = "";
        if (maybePayload !== undefined) {
            token = idOrToken;
            id = payloadOrId;
            payload = maybePayload;
        } else {
            id = idOrToken;
            payload = payloadOrId;
        }
        const data = await send("PATCH", "/admin/reports/" + encodeURIComponent(id), payload, token);
        if (!data.success || !data.report) {
            throw new Error("Report update returned an unexpected response.");
        }
        return data;
    }

    async function adminListBuses() {
        return get("/admin/buses");
    }

    async function adminCreateBus(payload) {
        return send("POST", "/admin/buses", payload);
    }

    async function adminUpdateBus(busId, payload) {
        return send("PATCH", "/admin/buses/" + encodeURIComponent(busId), payload);
    }

    async function adminDeleteBus(busId, cascade) {
        const qs = cascade ? "?cascade=true" : "";
        return request("/admin/buses/" + encodeURIComponent(busId) + qs, { method: "DELETE" });
    }

    async function adminCreateRoute(payload) {
        return send("POST", "/admin/routes", payload);
    }

    async function adminUpdateRoute(routeId, payload) {
        return send("PATCH", "/admin/routes/" + encodeURIComponent(routeId), payload);
    }

    async function adminDeleteRoute(routeId) {
        return request("/admin/routes/" + encodeURIComponent(routeId), { method: "DELETE" });
    }

    async function adminListStops() {
        return get("/admin/stops");
    }

    async function adminCreateStop(payload) {
        return send("POST", "/admin/stops", payload);
    }

    async function adminUpdateStop(stopId, payload) {
        return send("PATCH", "/admin/stops/" + encodeURIComponent(stopId), payload);
    }

    async function adminDeleteStop(stopId) {
        return request("/admin/stops/" + encodeURIComponent(stopId), { method: "DELETE" });
    }

    async function adminListAuditLogs(limit) {
        const qs = limit ? ("?limit=" + encodeURIComponent(limit)) : "";
        return get("/admin/audit-logs" + qs);
    }

    window.busApi = {
        getApiBase: getApiBase,
        getBuses: getBuses,
        getStops: getStops,
        getRoutes: getRoutes,
        searchBuses: searchBuses,
        searchRoutes: searchRoutes,
        createReport: createReport,
        adminLogin: adminLogin,
        adminLogout: adminLogout,
        adminMe: adminMe,
        adminListReports: adminListReports,
        adminUpdateReport: adminUpdateReport,
        adminListBuses: adminListBuses,
        adminCreateBus: adminCreateBus,
        adminUpdateBus: adminUpdateBus,
        adminDeleteBus: adminDeleteBus,
        adminCreateRoute: adminCreateRoute,
        adminUpdateRoute: adminUpdateRoute,
        adminDeleteRoute: adminDeleteRoute,
        adminListStops: adminListStops,
        adminCreateStop: adminCreateStop,
        adminUpdateStop: adminUpdateStop,
        adminDeleteStop: adminDeleteStop,
        adminListAuditLogs: adminListAuditLogs
    };
})();
