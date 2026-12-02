import axios from "axios";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:7777/api";

// Standard API Client for Institution Portal
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

// Request Interceptor: Attach JWT Token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("tenantToken");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Handle 401 Unauthorized & 403 Suspended/Deactivated
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLoginRequest = error.config?.url?.includes("/auth/login");
    const errCode = error.response?.data?.code;
    const isAccountBlocked =
      error.response?.status === 403 &&
      (errCode === "ACCOUNT_SUSPENDED" || errCode === "ACCOUNT_DEACTIVATED");

    if ((error.response?.status === 401 || isAccountBlocked) && !isLoginRequest) {
      console.warn("Session revoked or account suspended — clearing tenant token");
      localStorage.removeItem("tenantToken");
      localStorage.removeItem("tenantUser");
      localStorage.removeItem("tenantInstitution");
      if (window.location.pathname !== "/login") {
        window.location.href = isAccountBlocked ? "/login?suspended=1" : "/login";
      }
    }
    return Promise.reject(error);
  }
);

export default api;

