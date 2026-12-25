import { inject } from "vitest";

// Real keys come from the running stack, replacing any placeholder build values.
const status = inject("supabaseStatus");

process.env.NEXT_PUBLIC_SUPABASE_URL = status.API_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = status.ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = status.SERVICE_ROLE_KEY;
process.env.SUPABASE_JWT_SECRET = status.JWT_SECRET;
process.env.SUPABASE_DB_URL = status.DB_URL;
