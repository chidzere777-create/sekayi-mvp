const API_BASE = `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/api/workers`;

async function request(path, options = {}, withTotal = false) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    credentials: "same-origin",
    ...options,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      message = body.error || message;
    } catch {
      // Keep status message when response is not JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  if (response.status === 204) return null;
  const body = await response.json();
  return withTotal
    ? {
        items: body,
        total: Number(response.headers.get("X-Total-Count") ?? body.length),
      }
    : body;
}

const json = (method, body) => ({
  method,
  body: JSON.stringify(body),
});

export const workersApi = {
  getConfig: () => request("/config"),

  // Account & sessions
  createAccount: () => request("/account", { method: "POST" }),
  getAccountMe: () => request("/account/me"),
  recoverAccount: (recoveryCode) =>
    request("/account/recover", json("POST", { recoveryCode })),
  logoutAccount: () => request("/account/logout", { method: "POST" }),

  // Public discovery
  listCategories: () => request("/categories"),
  listLocations: () => request("/locations"),
  listProviders: (params = {}, signal) => {
    const query = new URLSearchParams();
    if (params.search) query.set("search", params.search);
    if (params.categoryId) query.set("categoryId", params.categoryId);
    if (params.subcategoryId !== undefined && params.subcategoryId !== "") {
      query.set("subcategoryId", String(params.subcategoryId));
    }
    if (params.location) query.set("location", params.location);
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    if (params.offset !== undefined) query.set("offset", String(params.offset));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request(`/providers${suffix}`, { signal }, true);
  },
  getProvider: (providerId) => request(`/providers/${encodeURIComponent(providerId)}`),

  // Administrator moderation
  checkAdminAccess: () => request("/admin/access", { cache: "no-store" }),
  listAdminProviderApplications: (scope = "pending") =>
    request(
      scope && scope !== "pending"
        ? `/admin/providers?scope=${encodeURIComponent(scope)}`
        : "/admin/providers",
    ),
  updateAdminProviderStatus: (providerId, status, note = "") =>
    request(
      `/admin/providers/${encodeURIComponent(providerId)}/status`,
      json("PATCH", { status, note }),
    ),

  // Provider ownership & profile
  getMyProvider: () => request("/me/provider"),
  createMyProvider: (body) => request("/me/provider", json("POST", body)),
  updateMyProvider: (body) => request("/me/provider", json("PATCH", body)),
  replaceMySkills: (skills) => request("/me/provider/skills", json("PUT", { skills })),
  replaceMyServiceAreas: (areas) =>
    request("/me/provider/service-areas", json("PUT", { areas })),
  createVerificationCase: (body) =>
    request("/me/provider/verification-cases", json("POST", body)),
  listMyProviderRequests: () => request("/me/provider/requests"),
  declineProviderRequest: (requestId) =>
    request(`/me/provider/requests/${encodeURIComponent(requestId)}/decline`, {
      method: "POST",
    }),
  createQuote: (requestId, body) =>
    request(
      `/me/provider/requests/${encodeURIComponent(requestId)}/quotes`,
      json("POST", body),
    ),
  listMyProviderBookings: () => request("/me/provider/bookings"),
  updateProviderBookingStatus: (bookingId, status) =>
    request(
      `/me/provider/bookings/${encodeURIComponent(bookingId)}/status`,
      json("PATCH", { status }),
    ),

  // Customer requests, quotes, bookings & reviews
  createServiceRequest: (body) => request("/service-requests", json("POST", body)),
  listMyServiceRequests: () => request("/me/service-requests"),
  acceptQuote: (requestId, quoteId, scheduledStartAt = null) =>
    request(
      `/service-requests/${encodeURIComponent(requestId)}/quotes/${encodeURIComponent(quoteId)}/accept`,
      json("POST", scheduledStartAt ? { scheduledStartAt } : {}),
    ),
  listMyBookings: () => request("/me/bookings"),
  updateCustomerBookingStatus: (bookingId, status) =>
    request(
      `/me/bookings/${encodeURIComponent(bookingId)}/status`,
      json("PATCH", { status }),
    ),
  createReview: (bookingId, body) =>
    request(`/bookings/${encodeURIComponent(bookingId)}/reviews`, json("POST", body)),

  // Dispute cases
  createDispute: (bookingId, body) =>
    request(`/me/bookings/${encodeURIComponent(bookingId)}/disputes`, json("POST", body)),
  listMyDisputes: () => request("/me/disputes"),
  getMyDispute: (disputeId) =>
    request(`/me/disputes/${encodeURIComponent(disputeId)}`),
  sendDisputeMessage: (disputeId, body) =>
    request(
      `/me/disputes/${encodeURIComponent(disputeId)}/messages`,
      json("POST", body),
    ),

  // Notifications
  listNotifications: () => request("/me/notifications"),
  markNotificationRead: (notificationId) =>
    request(`/me/notifications/${notificationId}/read`, { method: "PATCH" }),

  // Administrator dispute case management
  listAdminDisputes: ({ status, limit = 50, offset = 0 } = {}) => {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) query.set("status", status);
    return request(`/admin/disputes?${query}`);
  },
  getAdminDispute: (disputeId) =>
    request(`/admin/disputes/${encodeURIComponent(disputeId)}`),
  assignAdminDisputeToSelf: (disputeId) =>
    request(`/admin/disputes/${encodeURIComponent(disputeId)}/assign`, {
      method: "POST",
    }),
  addAdminDisputeNote: (disputeId, body) =>
    request(
      `/admin/disputes/${encodeURIComponent(disputeId)}/notes`,
      json("POST", { body }),
    ),
  requestAdminDisputeInformation: (disputeId, input) =>
    request(
      `/admin/disputes/${encodeURIComponent(disputeId)}/request-information`,
      json("POST", input),
    ),
  decideAdminDispute: (disputeId, input) =>
    request(
      `/admin/disputes/${encodeURIComponent(disputeId)}/decision`,
      json("POST", input),
    ),
  reopenAdminDispute: (disputeId, reason) =>
    request(
      `/admin/disputes/${encodeURIComponent(disputeId)}/reopen`,
      json("POST", { reason }),
    ),
};
