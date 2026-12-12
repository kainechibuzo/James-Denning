// Layout fixture: the company builder's cards inside a chat thread, with the
// production components and only the CSS a chat loads (the app styles,
// ChatHome's and the LaunchCards chunk's; not JD Cloud's). ?theme=light|dark.
import React from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/app.css";
import "../../src/chat/chat-home.css";
import "../../src/chat/structured-response.css";
import { LaunchCards } from "../../src/chat/LaunchCards.jsx";

const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.body.dataset.theme = theme;

const BUSINESS = "00000000-0000-4000-8000-0000000000b1";
const event = (name, result) => ({ name, status: "completed", toolOutput: JSON.stringify({ ok: true, result }) });
const IDEAS = [
  { name: "Lekki Laundry Co", industry: "Laundry", location: "Lekki, Lagos", pitch: "Pickup and delivery laundry for busy professionals, paid per bag or by monthly subscription.", customers: "Busy professionals and short-let hosts in Lekki and Ajah", revenue: "Per-bag washes plus monthly plans", price: "₦4,500 a bag", million: "1,100 subscribers at ₦75,000 a month (₦1.55bn a year at ₦1,550 to $1)", startup_cost: "₦1.2m", first_sale: "2 weeks", risk: "Fuel and power costs eat the margin" },
  { name: "Ikeja Meal Prep", industry: "Food", location: "Ikeja, Lagos", pitch: "Weekly healthy meal boxes delivered to offices in Ikeja.", customers: "Office workers and HR teams", price: "₦18,000 a week", million: "1,400 weekly boxes", startup_cost: "₦2.5m", first_sale: "3 weeks", risk: "Food safety and spoilage" },
  { name: "Yaba Device Repairs", industry: "Repairs", location: "Yaba, Lagos", pitch: "Same-day phone and laptop repairs with free pickup for students and startups.", price: "From ₦8,000", startup_cost: "₦900k", first_sale: "1 week", risk: "Parts supply" },
];
const PLAN = ["Validate demand with twenty customer interviews in Lekki", "Set prices, costs and margins for each service", "Write launch posts and WhatsApp scripts", "Line up two riders and a detergent supplier", "Open the first 50 subscriptions"];
const ideas = [event("suggest_business_ideas", { ideas: IDEAS, recommended: 0, assumptions: "₦1,550 to $1; a ₦2m starting budget; Lagos first." })];
const launch = [event("launch_business", {
  launched: true, business: { id: BUSINESS, name: "Lekki Laundry Co", industry: "Laundry", created: true }, notes_saved: 6,
  cloud: { tables: [{ name: "Orders", status: "created" }, { name: "Riders", status: "created" }, { name: "Products and prices", status: "created" }, { name: "Suppliers", status: "not_created", reason: "This business has 5 tables, the most its Free plan holds." }], plan: { key: "free", name: "Free", table_limit: 5, row_limit: 1000 } },
  checklist: { saved: 9, tasks: ["Register the business name with CAC"] }, plan: PLAN,
  launch_manager: { role: "business_advisor", label: "Launch Manager", brief: `You are the Launch Manager for Lekki Laundry Co.\n${PLAN.map((part, index) => `${index + 1}. ${part}`).join("\n")}`, started: false },
})];
const quote = [event("quote_jd_cloud_plan", { quoted: true, charging: false, quote: {
  quote_id: "00000000-0000-4000-8000-0000000000c1", business_id: BUSINESS, business_name: "Lekki Laundry Co", plan: "growth", plan_name: "Growth", from_plan: "free", from_plan_name: "Free",
  amount_minor: 500000, currency: "NGN", table_limit: 20, row_limit: 10000, usage: { tables: 5, rows: 56 }, fits: true, status: "awaiting_approval", expires_at: "2027-01-18T10:00:00Z", can_decide: true,
} })];

function Chat() {
  const onBuild = async () => true;
  return (
    <div className="jd-command reference-command jd-conversation">
      <div className="jd-main">
        <div className="jd-scroll">
          <div className="jd-thread">
            {[ideas, launch, quote].map((events, index) => (
              <div className="jd-message assistant" key={index}>
                <LaunchCards events={events} role="owner" onBuild={onBuild} onOpenBusiness={() => {}} onOpenSpecialists={() => {}} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Chat />);
