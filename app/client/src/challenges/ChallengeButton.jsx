import { useAuth } from "../auth/AuthContext.jsx";
import { useChallenges } from "./ChallengesContext.jsx";

/** Кнопка «Бросить вызов» в профиле игрока — только вошедшему и не в своём профиле. */
export default function ChallengeButton({ player }) {
  const { user } = useAuth();
  const challenges = useChallenges();
  if (!user || !challenges || user.id === player.id || player.blocked) return null;
  return (
    <button className="btn btn--primary btn--sm ch-profile-btn" onClick={() => challenges.openComposer(player)}>
      Бросить вызов
    </button>
  );
}
