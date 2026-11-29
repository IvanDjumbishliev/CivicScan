import { publicDemoEnabled } from "@/lib/public-demo/mode";
import { Dashboard } from "@/components/dashboard/dashboard";
export default function DashboardPage() { return <Dashboard publicDemo={publicDemoEnabled()} />; }
