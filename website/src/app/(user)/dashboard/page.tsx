import { getUserBridges } from "@/app/data/bridges";
import { BridgeLiveDashboard } from "@/components/bridge-live-dashboard";

export default async function DashboardPage() {
  const bridges = await getUserBridges();
  return <BridgeLiveDashboard bridges={bridges} />;
}
