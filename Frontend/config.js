// Website API configuration.
//
// For production deployment (e.g., Vercel frontend + Render backend):
// Replace "" with your deployed Render backend API URL, for example:
//   window.BUS_API_BASE = "https://your-render-service.onrender.com/api";
//
// Leave it as "" during local development — Frontend/api.js automatically uses
// http://localhost:8000/api when opened on localhost / 127.0.0.1.


const isLocal = ["localhost", "127.0.0.1", "0.0.0.0"].includes(window.location.hostname);

window.BUS_API_BASE = isLocal
    ? ""
    : "https://dhaka-city-bus-roads-finders-main.onrender.com/api";
