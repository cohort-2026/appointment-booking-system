import { AnalyticsPage } from "../../shared/analyticsPage";
import { useBusinessDashboard } from "@/context/BusinessDashboardContext";
import { useAuth } from "../../../hooks/useAuth";

export default function BusinessAnalytics() {
  const { data } = useBusinessDashboard();
  const { user } = useAuth();

  return (
    <AnalyticsPage
      kind="business"
      businessName={data?.business?.name ?? ""}
      email={data?.business?.email ?? user?.email ?? ""}
    />
  );
}
