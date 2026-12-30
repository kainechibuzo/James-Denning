import { useState } from "react";
import { useQuery } from "../data/context";
import { roleName } from "../config/catalogues";
import { Card, Empty, Load, Meter, Notice, Page, Status, Tabs } from "../ui/kit";

const when = (date: string) => {
  if (!date) return "";
  const d = new Date(date);
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
};

export function Organization() {
  const [tab, setTab] = useState("team");
  const hiring = useQuery("hiring");
  const workforce = useQuery("workforce");
  const specialists = useQuery("runs");

  return (
    <Page eyebrow="People" title="Organization" intro="Your full team: human employees and AI specialists." wide>
      <Tabs value={tab} onChange={setTab} tabs={[
        ["team", "Full team"],
        ["human", "Human employees"],
        ["ai", "AI specialists"]
      ]} />

      {tab === "team" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card title="Human employees" hint={`${hiring.data?.hires?.length || 0} active hires`} />
            <Card title="AI specialists" hint={`${specialists.data?.items?.filter((r: any) => r.status === "active").length || 0} active`} />
          </div>
          <p className="text-sm text-muted">View your complete team structure below. Human employees are hired through Recruitment; AI specialists are hired through Specialists.</p>
          <Load q={hiring}>{(h: any) => (
            <Load q={workforce}>{(w: any) => (
              <Load q={specialists}>{(s: any) => {
                const humanHires = h.hires || [];
                const aiHires = s.items?.filter((r: any) => r.status === "active" || r.status === "paused") || [];
                const workforceEmployees = w.items || [];

                if (!humanHires.length && !aiHires.length && !workforceEmployees.length) {
                  return <Empty title="No team members yet">Hire employees or specialists to build your team.</Empty>;
                }

                return (
                  <div className="space-y-3">
                    <h3 className="font-semibold text-muted">Human Employees</h3>
                    {humanHires.length > 0 ? humanHires.map((hire: any) => (
                      <Card key={hire.id} title={hire.name} hint={`Hired · ${h.roles.find((r: any) => r.id === hire.roleId)?.title || "Unknown role"}`} actions={<Status value={hire.status} />}>
                        <Meter label={`${hire.quota.metric} (${hire.quota.unit})`} used={hire.progress} max={Number(hire.quota.target)} />
                        <p className="mt-2 text-xs text-muted">Target: {hire.quota.target} {hire.quota.metric} per {hire.quota.period}</p>
                      </Card>
                    )) : <p className="text-sm text-muted">No human employees hired yet.</p>}

                    <h3 className="mt-6 font-semibold text-muted">AI Specialists</h3>
                    {aiHires.length > 0 ? aiHires.map((spec: any) => (
                      <Card key={spec.id} title={roleName(spec.role)} hint={`${spec.cadence} · ${spec.delivered}/${spec.max} delivered`} actions={<Status value={spec.status} />}>
                        <p className="text-sm">{spec.brief}</p>
                        {spec.reason && <div className="mt-2"><Notice tone="warn">{spec.reason}</Notice></div>}
                      </Card>
                    )) : <p className="text-sm text-muted">No AI specialists hired yet.</p>}

                    {workforceEmployees.length > 0 && (
                      <>
                        <h3 className="mt-6 font-semibold text-muted">Workforce Instances</h3>
                        {workforceEmployees.map((emp: any) => (
                          <Card key={emp.id} title={emp.name} hint={`${emp.team} · ${emp.shadowMinutes} shadow minutes`} actions={<Status value={emp.status} />} />
                        ))}
                      </>
                    )}
                  </div>
                );
              }}</Load>
            )}</Load>
          )}</Load>
        </div>
      )}

      {tab === "human" && (
        <Load q={hiring}>{(d: any) => (
          <div className="space-y-3">
            {d.hires?.length > 0 ? d.hires.map((hire: any) => (
              <Card key={hire.id} title={hire.name} hint={`${d.roles.find((r: any) => r.id === hire.roleId)?.title || "Unknown role"}`} actions={<Status value={hire.status} />}>
                <div className="space-y-3">
                  <Meter label={`${hire.quota.metric} (${hire.quota.unit})`} used={hire.progress} max={Number(hire.quota.target)} />
                  {hire.entries?.length > 0 && (
                    <ul className="text-xs text-muted">
                      {hire.entries.map((e: any, i: number) => <li key={i}>+{e.value} {e.note} · {when(e.at)}</li>)}
                    </ul>
                  )}
                  {hire.status === "active" && (
                    <p className="text-xs text-muted">Target: {hire.quota.target} {hire.quota.metric} per {hire.quota.period}</p>
                  )}
                </div>
              </Card>
            )) : <Empty title="No human employees hired yet">Go to Recruitment to hire team members.</Empty>}
          </div>
        )}</Load>
      )}

      {tab === "ai" && (
        <Load q={specialists}>{(d: any) => {
          const active = d.items?.filter((r: any) => r.status === "active" || r.status === "paused") || [];
          return (
            <div className="space-y-3">
              {active.length > 0 ? active.map((spec: any) => (
                <Card key={spec.id} title={roleName(spec.role)} hint={`${spec.cadence} · ${spec.delivered}/${spec.max} delivered`} actions={<Status value={spec.status} />}>
                  <p className="text-sm">{spec.brief}</p>
                  {spec.reason && <div className="mt-2"><Notice tone="warn">{spec.reason}</Notice></div>}
                </Card>
              )) : <Empty title="No AI specialists hired yet">Go to Specialists to hire AI team members.</Empty>}
            </div>
          );
        }}</Load>
      )}
    </Page>
  );
}
