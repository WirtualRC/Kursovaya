import { useSearchParams } from "react-router-dom";
import { Tabs } from "../../components/common.jsx";
import MapsTab from "./MapsTab.jsx";
import OverviewTab from "./OverviewTab.jsx";
import UsersTab from "./UsersTab.jsx";

const TABS = [
  { id: "users", label: "Пользователи", Component: UsersTab },
  { id: "maps", label: "Карты", Component: MapsTab },
  { id: "overview", label: "Турниры и статистика", Component: OverviewTab },
];

/** /admin — администрирование (только для роли admin, см. RequireAdmin). */
export default function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab")) ?? TABS[0];
  return (
    <div className="page">
      <h1>Администрирование</h1>
      <Tabs items={TABS} value={tab.id} onChange={(id) => setParams({ tab: id }, { replace: true })} />
      <tab.Component />
    </div>
  );
}
