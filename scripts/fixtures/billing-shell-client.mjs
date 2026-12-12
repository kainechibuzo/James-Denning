// The site fixture's synthetic backend, with the Billing page's two calls
// (jd-billing and jd-automation's billing.summary) answered by the billing
// fixture, so the Billing page can be checked inside the real workspace shell.
import { supabase as site } from "./site-ui-client.mjs";
import { supabase as billing } from "./billing-client.mjs";

export * from "./site-ui-client.mjs";
export const supabase = {
  ...site,
  functions: {
    async invoke(name, options = {}) {
      const action = options?.body?.action;
      if (name === "jd-billing" || (name === "jd-automation" && action === "billing.summary")) return billing.functions.invoke(name, options);
      return site.functions.invoke(name, options);
    },
  },
};
export default supabase;
