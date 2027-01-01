// Operations blueprints are planned businesses. The Businesses hub lists them
// beside real business profiles, but a chat can only be scoped to a business
// profile (a jd_businesses row). These helpers decide which blueprints still
// need a profile and build the request that creates one, so the chat picker
// and the Businesses hub always agree on the same list.

export function normaliseBusinessName(value) {
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

// Blueprints that do not have a business profile yet, newest first (the
// order the server returns). A blueprint is matched to a profile by its
// source_blueprint_id when the server includes it, or by name: names are
// unique per workspace and setting a blueprint up copies its title verbatim.
// Rejected blueprints are never offered, and duplicate titles collapse to the
// first (newest) blueprint because a second profile with that name would be
// refused by the server anyway.
export function blueprintsAwaitingBusiness(blueprints, businesses) {
  const profiles = Array.isArray(businesses) ? businesses : [];
  const takenNames = new Set(profiles.map((item) => normaliseBusinessName(item?.name)).filter(Boolean));
  const linkedBlueprints = new Set(profiles.map((item) => item?.source_blueprint_id).filter(Boolean));
  const offered = new Set();
  const awaiting = [];
  for (const blueprint of Array.isArray(blueprints) ? blueprints : []) {
    if (!blueprint?.id || blueprint.status === "rejected") continue;
    const key = normaliseBusinessName(blueprint.title);
    if (key.length < 2 || takenNames.has(key) || linkedBlueprints.has(blueprint.id) || offered.has(key)) continue;
    offered.add(key);
    awaiting.push(blueprint);
  }
  return awaiting;
}

// The businesses.create body that turns a blueprint into a business profile.
// The blueprint's business model becomes the profile description, so JD
// starts every scoped chat knowing how the business makes money.
export function blueprintBusinessPayload(blueprint) {
  const model = blueprint?.blueprint_json?.businessModel;
  return {
    action: "businesses.create",
    name: String(blueprint?.title ?? "").trim().replace(/\s+/g, " ").slice(0, 140),
    industry: String(blueprint?.industry ?? "").trim().slice(0, 120),
    description: typeof model === "string" ? model.trim().slice(0, 2000) : "",
    sourceBlueprintId: blueprint?.id,
  };
}

// Find the business profile created from (or named after) a blueprint.
export function businessForBlueprint(businesses, blueprint) {
  const key = normaliseBusinessName(blueprint?.title);
  return (Array.isArray(businesses) ? businesses : []).find((item) =>
    item?.id && (item.source_blueprint_id === blueprint?.id || (key && normaliseBusinessName(item.name) === key))
  ) || null;
}
