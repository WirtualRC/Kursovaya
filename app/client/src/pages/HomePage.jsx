import { Link, useNavigate } from "react-router-dom";
import { homeApi } from "../api/home.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { loginPath } from "../auth/guards.jsx";
import { Badge, UserLink } from "../components/common.jsx";
import { IconEye, IconGrid, IconTrophy, PieceIcon } from "../components/icons.jsx";
import { useRequest } from "../hooks/useRequest.js";
import { formatDateTime } from "../game/format.js";
import { TOURNAMENT_STATUS, mapLabel } from "../game/labels.js";
import ShowcaseBoard from "../home/ShowcaseBoard.jsx";
import "../styles/home.css";

const POLL_MS = 15000;

const formatCount = (n) => (n == null ? "—" : n.toLocaleString("ru-RU"));

/** Иконка графика рейтинга (в общем наборе иконок такой нет). */
const IconChart = () => (
  <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 3v18h18M7 15l4-4 3 3 6-7" />
  </svg>
);

const FEATURES = [
  {
    icon: <IconChart />,
    title: "Рейтинг Эло",
    text: "Каждая партия меняет рейтинг, а соперника подбирают близкого по силе.",
  },
  {
    icon: <IconTrophy />,
    title: "Круговые турниры",
    text: "Каждый участник играет с каждым. Создайте свой турнир с набором карт.",
  },
  {
    icon: <IconGrid />,
    title: "Карты со стенами",
    text: "Стены меняют связи клеток. Карты пула и случайные поля от 10×10 до 25×25.",
  },
];

/** Живые счётчики платформы из /api/home. */
function Counters({ stats }) {
  const items = [
    { label: "игроков", value: stats?.players },
    { label: "сыграно партий", value: stats?.games_finished },
    { label: "сейчас в сети", value: stats?.online, live: true },
    { label: "идёт партий", value: stats?.games_live },
  ];
  return (
    <dl className="hero__counters">
      {items.map((i) => (
        <div key={i.label} className="hero__counter">
          <dt>
            {i.live && <span className="live-dot" aria-hidden />}
            {i.label}
          </dt>
          <dd>{formatCount(i.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Главные кнопки: гостю — регистрация и вход, вошедшему — игра и турниры. */
function HeroActions({ user }) {
  if (user)
    return (
      <div className="hero__actions">
        <Link className="btn btn--primary hero__cta" to="/play">
          <PieceIcon color="blue" /> Играть
        </Link>
        <Link className="btn btn--dark hero__cta" to="/tournaments">
          <IconTrophy /> Турниры
        </Link>
      </div>
    );
  return (
    <>
      <div className="hero__actions">
        <Link className="btn btn--primary hero__cta" to={loginPath("/play", "/register")}>
          Зарегистрироваться
        </Link>
        <Link className="btn btn--dark hero__cta" to={loginPath("/play")}>
          Войти
        </Link>
      </div>
      <p className="hero__note muted">
        Без входа можно <Link to="/watch">смотреть партии</Link>, рейтинг и турниры.
      </p>
    </>
  );
}

function Hero({ user, stats }) {
  return (
    <section className="hero">
      <div className="hero__board">
        <ShowcaseBoard />
      </div>
      <div className="hero__text">
        <h1 className="hero__title">
          Играйте в&nbsp;«Вирусы» <span className="hero__accent">онлайн</span>
        </h1>
        <p className="hero__lead">
          Ставьте крестики рядом со своей колонией, захватывайте крестики соперника и отрезайте его от поля. Три
          действия за серию, часы идут — побеждает тот, кто займёт больше клеток.
        </p>
        <Counters stats={stats} />
        <HeroActions user={user} />
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className="home-features">
      {FEATURES.map((f) => (
        <div key={f.title} className="feature card">
          <div className="feature__icon">{f.icon}</div>
          <div>
            <h3 className="feature__title">{f.title}</h3>
            <p className="feature__text muted">{f.text}</p>
          </div>
        </div>
      ))}
    </section>
  );
}

/** Карточка-раздел нижнего ряда: заголовок со ссылкой «все» и содержимое. */
function Block({ title, to, more, children }) {
  return (
    <section className="home-block card">
      <div className="home-block__head">
        <h2>{title}</h2>
        <Link to={to}>{more}</Link>
      </div>
      {children}
    </section>
  );
}

function LiveGames({ games }) {
  const navigate = useNavigate();
  return (
    <Block title="Идут сейчас" to="/watch" more="Все партии">
      {!games?.length ? (
        <p className="home-block__empty muted">Сейчас никто не играет.</p>
      ) : (
        <ul className="home-list">
          {games.map((g) => (
            <li key={g.id} className="home-list__row home-list__row--click" onClick={(e) => !e.target.closest("a") && navigate(`/game/${g.id}`)}>
              <div className="home-live">
                <span className="home-live__player">
                  <PieceIcon color="blue" /> {g.blue.username}
                </span>
                <span className="home-live__player">
                  <PieceIcon color="red" /> {g.red.username}
                </span>
                <span className="home-live__meta muted">{mapLabel(g.map)}</span>
              </div>
              <Link className="btn btn--dark btn--sm" to={`/game/${g.id}`} aria-label={`Смотреть партию ${g.blue.username} — ${g.red.username}`}>
                <IconEye />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function Tournaments({ items }) {
  return (
    <Block title="Турниры" to="/tournaments" more="Все турниры">
      {!items?.length ? (
        <p className="home-block__empty muted">Открытых турниров нет.</p>
      ) : (
        <ul className="home-list">
          {items.map((t) => (
            <li key={t.id} className="home-list__row">
              <div className="home-tour">
                <Link className="home-tour__name" to={`/tournaments/${t.id}`}>
                  {t.name}
                </Link>
                <span className="muted">
                  {formatDateTime(t.starts_at)} · {t.players} из {t.max_players}
                </span>
              </div>
              <Badge kind={t.status}>{TOURNAMENT_STATUS[t.status] ?? t.status}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function TopPlayers({ players }) {
  return (
    <Block title="Лучшие игроки" to="/rating" more="Рейтинг">
      {!players?.length ? (
        <p className="home-block__empty muted">Рейтинг появится после первых партий.</p>
      ) : (
        <ol className="home-list home-top">
          {players.map((p, i) => (
            <li key={p.id} className="home-list__row">
              <span className={`home-top__place${i < 3 ? " home-top__place--medal" : ""}`}>{i + 1}</span>
              <UserLink user={p} />
              <b className="home-top__rating">{p.rating}</b>
            </li>
          ))}
        </ol>
      )}
    </Block>
  );
}

/** / — главная страница: показ партий, счётчики, возможности, идущие партии, турниры и лучшие игроки. */
export default function HomePage() {
  const { user } = useAuth();
  // Ошибку загрузки не показываем: главная остаётся полезной и без данных (счётчики — «—»).
  const { data } = useRequest(homeApi.get, [], { pollMs: POLL_MS });

  return (
    <div className="home">
      <Hero user={user} stats={data?.stats} />
      <Features />
      <div className="home-grid">
        <LiveGames games={data?.live} />
        <Tournaments items={data?.tournaments} />
        <TopPlayers players={data?.top} />
      </div>
      <footer className="home-footer muted">
        <span>
          <PieceIcon color="blue" /> <PieceIcon color="red" kind="square" /> «Вирусы» — онлайн-игра для двоих
        </span>
        <nav>
          <Link to="/watch">Смотреть</Link>
          <Link to="/rating">Рейтинг</Link>
          <Link to="/tournaments">Турниры</Link>
        </nav>
      </footer>
    </div>
  );
}
