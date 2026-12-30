/** Display catalogues. Prices are shown for information; the server alone decides what is charged. */
export const SPECIALISTS = [
  ["software_engineer", "Frontend Developer", "Interfaces, components and implementation notes"],
  ["research_analyst", "Market Research Analyst", "Market sizing, competitors and sourced findings"],
  ["finance_analyst", "Finance & Forecast Analyst", "Forecasts, unit economics and cash scenarios"],
  ["security_reviewer", "Security Review Agent", "Threats, auth review and hardening checklist"],
  ["product_designer", "Product & UX Designer", "Flows, wireframe briefs and usability review"],
  ["operations_planner", "Operations Planner Agent", "Processes, schedules and capacity plans"],
  ["business_advisor", "Business Strategy Advisor", "Positioning, pricing and go-to-market"],
  ["quality_assurance", "Quality Assurance Agent", "Test plans, acceptance criteria and defects"],
  ["outreach_specialist", "Outreach & Distribution Agent", "Emails, posts and public-source prospects"],
] as const;

export const roleName = (id: string) => SPECIALISTS.find((s) => s[0] === id)?.[1] ?? id;

export const CADENCES = [
  ["once", "Once"], ["continuous", "Continuous"], ["hourly", "Hourly"],
  ["every_6_hours", "Every 6 hours"], ["daily", "Daily"], ["weekly", "Weekly"],
] as const;

export const PLANS = [
  { key: "starter", price: 9000, months: 1, rounds: 10, recommended: false },
  { key: "pro", price: 20000, months: 1, rounds: 25, recommended: true },
];
export const PACKS = [
  { key: "work_5", price: 1500, rounds: 5 },
  { key: "work_10", price: 2500, rounds: 10 },
];
export const CLOUD_PLANS = [
  { key: "free", name: "Free", tables: 5, rows: 1000 },
  { key: "growth", name: "Growth", tables: 20, rows: 10000 },
  { key: "scale", name: "Scale", tables: 50, rows: 100000 },
];
export const CLOUD_LIMITS = { columns: 40, rowBytes: 8192, rowsPerSave: 500 };
export const COLUMN_TYPES = ["text", "long_text", "number", "date", "email", "phone", "url", "choice", "boolean"];

export const INDUSTRY_PRESETS = [
  ["retail", "Retail & commerce"], ["food", "Food & hospitality"], ["agency", "Agency & services"],
  ["software", "Software & SaaS"], ["logistics", "Logistics & field work"], ["health", "Health & wellness"],
  ["general", "General business"],
] as const;

export const DEPARTMENTS = ["Operations", "Sales", "Finance", "Marketing", "Product", "Support"];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
