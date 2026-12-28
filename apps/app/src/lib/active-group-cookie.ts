export const ACTIVE_GROUP_COOKIE = "padelaso_active_group_id";

/** Set while someone looks around the sample group. Their own active group stays in the cookie above. */
export const SAMPLE_GROUP_COOKIE = "padelaso_sample_group";

export function clearSampleGroupCookie() {
  document.cookie = `${SAMPLE_GROUP_COOKIE}=;path=/;max-age=0;samesite=lax`;
}

export function setActiveGroupCookie(id: string) {
  document.cookie = `${ACTIVE_GROUP_COOKIE}=${encodeURIComponent(id)};path=/;max-age=31536000;samesite=lax`;
}

export function clearActiveGroupCookie() {
  document.cookie = `${ACTIVE_GROUP_COOKIE}=;path=/;max-age=0;samesite=lax`;
}
