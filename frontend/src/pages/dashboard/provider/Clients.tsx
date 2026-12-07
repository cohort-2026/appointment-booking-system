import { ClientsPage } from "../../shared/ClientsPage";
import { useAuth } from "../../../hooks/useAuth";

export default function ProviderClients() {
  const { user } = useAuth();
  const businessName = user?.soleProvider?.displayName
    || (user ? `${user.firstName} ${user.lastName ?? ""}`.trim() : "");

  return <ClientsPage kind="provider" businessName={businessName} email={user?.email ?? ""} />;
}
