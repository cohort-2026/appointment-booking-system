import { ClientsPage } from "../../shared/ClientsPage";
import { useBusinessDashboard } from "@/context/BusinessDashboardContext";
import { useAuth } from "../../../hooks/useAuth";

export default function BusinessClients() {
  const { data } = useBusinessDashboard();
  const { user } = useAuth();

  return (
    <ClientsPage
      kind="business"
      businessName={data?.business?.name ?? ""}
      email={data?.business?.email ?? user?.email ?? ""}
    />
  );
}
