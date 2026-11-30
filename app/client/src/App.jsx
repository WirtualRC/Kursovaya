import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.jsx";
import { GuestOnly, RequireAdmin, RequireAuth } from "./auth/guards.jsx";
import { SocketProvider } from "./socket/SocketContext.jsx";
import { ChallengesProvider } from "./challenges/ChallengesContext.jsx";
import Layout from "./components/Layout.jsx";
import { LoginPage, RegisterPage } from "./pages/AuthPages.jsx";
import HomePage from "./pages/HomePage.jsx";
import PlayPage from "./pages/PlayPage.jsx";
import BotGamePage from "./bot/BotGamePage.jsx";
import GamePage from "./pages/game/GamePage.jsx";
import ReplayPage from "./pages/game/ReplayPage.jsx";
import WatchPage from "./pages/WatchPage.jsx";
import RatingPage from "./pages/RatingPage.jsx";
import ProfilePage from "./pages/profile/ProfilePage.jsx";
import TournamentsPage from "./pages/tournament/TournamentsPage.jsx";
import TournamentPage from "./pages/tournament/TournamentPage.jsx";
import TournamentFormPage from "./pages/tournament/TournamentFormPage.jsx";
import MyMapsPage from "./pages/maps/MyMapsPage.jsx";
import AdminPage from "./pages/admin/AdminPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

// Флаги будущей версии react-router: поведение v7 сразу, без предупреждений в консоли.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

export default function App() {
  return (
    <BrowserRouter future={ROUTER_FUTURE}>
      <AuthProvider>
        <SocketProvider>
          <ChallengesProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route element={<GuestOnly />}>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                </Route>
                {/* Открыто и гостю: только просмотр. */}
                <Route index element={<HomePage />} />
                <Route path="/game/:id" element={<GamePage />} />
                <Route path="/games/:id" element={<ReplayPage />} />
                <Route path="/watch" element={<WatchPage />} />
                <Route path="/rating" element={<RatingPage />} />
                <Route path="/users/:username" element={<ProfilePage />} />
                <Route path="/tournaments" element={<TournamentsPage />} />
                <Route path="/tournaments/:id" element={<TournamentPage />} />
                <Route element={<RequireAuth />}>
                  <Route path="/play" element={<PlayPage />} />
                  <Route path="/bot/:id" element={<BotGamePage />} />
                  <Route path="/tournaments/new" element={<TournamentFormPage />} />
                  <Route path="/tournaments/:id/edit" element={<TournamentFormPage />} />
                  <Route path="/maps" element={<MyMapsPage />} />
                  <Route element={<RequireAdmin />}>
                    <Route path="/admin" element={<AdminPage />} />
                  </Route>
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </ChallengesProvider>
        </SocketProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
