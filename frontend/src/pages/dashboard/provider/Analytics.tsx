import { AnalyticsPage } from "../../shared/analyticsPage";
import { useAuth } from "../../../hooks/useAuth";

export default function ProviderAnalytics() {
  const { user } = useAuth();
  const businessName = user?.soleProvider?.displayName
    || (user ? `${user.firstName} ${user.lastName ?? ""}`.trim() : "");

  return <AnalyticsPage key={user?.id} kind="provider" businessName={businessName} email={user?.email ?? ""} />;
}
