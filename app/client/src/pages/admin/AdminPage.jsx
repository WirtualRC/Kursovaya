import { useSearchParams } from "react-router-dom";
import { Tabs } from "../../components/common.jsx";
import GamesTab from "./GamesTab.jsx";
import MapsTab from "./MapsTab.jsx";
import OverviewTab from "./OverviewTab.jsx";
import RatingLogTab from "./RatingLogTab.jsx";
import TournamentsTab from "./TournamentsTab.jsx";
import UsersTab from "./UsersTab.jsx";
import "../../styles/admin.css";

const TABS = [
  { id: "overview", label: "Обзор", Component: OverviewTab },
  { id: "users", label: "Пользователи", Component: UsersTab },
  { id: "games", label: "Партии", Component: GamesTab },
  { id: "maps", label: "Карты", Component: MapsTab },
  { id: "tournaments", label: "Турниры", Component: TournamentsTab },
  { id: "rating", label: "Журнал рейтинга", Component: RatingLogTab },
];

/**
 * /admin — администрирование (только для роли admin, см. RequireAdmin).
 * Вкладка и состояние её таблицы — в строке адреса (/admin?tab=games&status=finished&page=2),
 * поэтому работают «Назад», перезагрузка и ссылки между вкладками с готовым фильтром.
 */
export default function AdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab")) ?? TABS[0];
  return (
    <div className="page page--admin">
      <h1>Администрирование</h1>
      {/* Новая вкладка открывается с чистыми фильтрами: параметры прошлой таблицы к ней не относятся. */}
      <Tabs items={TABS} value={tab.id} onChange={(id) => setParams({ tab: id })} />
      <tab.Component key={tab.id} />
    </div>
  );
}
