import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// GMMS is mostly dynamic (database-backed, session-scoped pages), so no
// incremental cache is configured. Static assets are served by the Worker's
// ASSETS binding. Add an R2 incremental cache override here later if ISR or
// cached full-route responses are introduced.
export default defineCloudflareConfig({});
