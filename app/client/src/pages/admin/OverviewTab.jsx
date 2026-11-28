import { useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "../../api/admin.js";
import { ErrorBox } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { reasonText } from "../../game/labels.js";
import { niceTicks, plural, shortDay } from "./charts.js";

const POLL_MS = 30000;
const GAMES = ["партия", "партии", "партий"];

/** Обзор: счётчики системы, партии по дням за 30 дней и причины завершения партий. */
export default function OverviewTab() {
  const { data: s, error } = useRequest(adminApi.stats, [], { pollMs: POLL_MS });
  if (error && !s) return <ErrorBox error={error} />;
  if (!s) return <div className="loading">Загрузка…</div>;

  const t = s.tournaments;
  return (
    <div className="adm-overview">
      <div className="adm-groups">
        <StatGroup
          title="Пользователи"
          items={[
            { label: "всего", value: s.users, to: "tab=users" },
            { label: "в сети", value: s.online },
            { label: "админов", value: s.admins, to: "tab=users&role=admin" },
            { label: "заблокировано", value: s.blocked_users, to: "tab=users&blocked=true" },
          ]}
        />
        <StatGroup
          title="Партии"
          items={[
            { label: "сыграно", value: s.games_finished, to: "tab=games&status=finished" },
            { label: "идёт сейчас", value: s.games_live, to: "tab=games&status=in_progress" },
            { label: "аннулировано", value: s.games_annulled, to: "tab=games&status=annulled" },
            { label: "не состоялось", value: s.games_not_played, to: "tab=games&status=not_played" },
          ]}
        />
        <StatGroup
          title="Карты"
          items={[
            { label: "в пуле (активных)", value: s.pool_maps, to: "tab=maps&active=true" },
            { label: "собственных", value: s.custom_maps, to: "tab=maps&kind=custom" },
            { label: "случайных", value: s.random_maps, to: "tab=maps&kind=random" },
          ]}
        />
        <StatGroup
          title="Турниры"
          items={[
            { label: "регистрация", value: t.registration, to: "tab=tournaments&status=registration" },
            { label: "идут", value: t.in_progress, to: "tab=tournaments&status=in_progress" },
            { label: "завершено", value: t.finished, to: "tab=tournaments&status=finished" },
            { label: "отменено", value: t.cancelled, to: "tab=tournaments&status=cancelled" },
          ]}
        />
      </div>

      <div className="adm-charts">
        <section className="card adm-chart-card">
          <h2>Сыграно партий за 30 дней</h2>
          <GamesByDay days={s.games_by_day} />
        </section>
        <section className="card adm-chart-card">
          <h2>Чем заканчиваются партии</h2>
          <EndReasons reasons={s.end_reasons} />
        </section>
      </div>
    </div>
  );
}

/** Группа счётчиков; счётчик со ссылкой открывает таблицу с нужным фильтром. */
function StatGroup({ title, items }) {
  return (
    <section className="card adm-group">
      <h2>{title}</h2>
      <div className="adm-group__items">
        {items.map((it) => {
          const body = (
            <>
              <div className="stat__value">{it.value}</div>
              <div className="stat__label">{it.label}</div>
            </>
          );
          return it.to ? (
            <Link key={it.label} className="stat adm-stat adm-stat--link" to={`/admin?${it.to}`}>
              {body}
            </Link>
          ) : (
            <div key={it.label} className="stat adm-stat">
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const W = 720;
const H = 220;
const PAD = { left: 34, right: 8, top: 26, bottom: 26 };

/** Столбчатая диаграмма партий по дням; при наведении (или фокусе) — подсказка с числом. */
function GamesByDay({ days }) {
  const [hover, setHover] = useState(null);
  const total = days.reduce((sum, d) => sum + d.games, 0);
  const ticks = niceTicks(Math.max(...days.map((d) => d.games)));
  const top = ticks[ticks.length - 1];
  const slot = (W - PAD.left - PAD.right) / days.length;
  const barW = Math.max(2, slot * 0.62); // тонкие столбцы с заметным зазором
  const y = (v) => PAD.top + (1 - v / top) * (H - PAD.top - PAD.bottom);
  const base = y(0);

  return (
    <>
      <p className="muted adm-chart-note">
        Всего: {total} {plural(total, GAMES)}
      </p>
      <svg className="adm-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Партии по дням за 30 дней, всего ${total}`} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line className="adm-chart__grid" x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
            <text className="adm-chart__label adm-chart__label--y" x={PAD.left - 6} y={y(v)}>
              {v}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          const h = base - y(d.games);
          const label = i % 5 === 4 || i === 0;
          return (
            <g
              key={d.day}
              className={"adm-chart__day" + (hover === i ? " adm-chart__day--on" : "")}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              tabIndex={0}
              aria-label={`${shortDay(d.day)}: ${d.games} ${plural(d.games, GAMES)}`}
            >
              {/* Невидимая полоса во всю высоту — по ней удобно навести мышь даже на нулевой день. */}
              <rect className="adm-chart__hit" x={PAD.left + i * slot} y={PAD.top} width={slot} height={base - PAD.top} />
              {h > 0 && <path className="adm-chart__bar" d={barPath(x, base, barW, h)} />}
              {label && (
                <text className="adm-chart__label adm-chart__label--x" x={x + barW / 2} y={H - 8}>
                  {shortDay(d.day)}
                </text>
              )}
            </g>
          );
        })}
        <line className="adm-chart__axis" x1={PAD.left} x2={W - PAD.right} y1={base} y2={base} />
        {hover !== null && <Tooltip day={days[hover]} x={PAD.left + (hover + 0.5) * slot} y={y(days[hover].games)} />}
      </svg>
    </>
  );
}

/** Столбец со скруглённым верхом, стоящий на оси. */
function barPath(x, base, w, h) {
  const r = Math.min(4, w / 2, h);
  const top = base - h;
  return `M${x} ${base}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + w - r}Q${x + w} ${top} ${x + w} ${top + r}V${base}Z`;
}

/** Подсказка над столбцом; у краёв сдвигается внутрь диаграммы. */
function Tooltip({ day, x, y }) {
  const text = `${shortDay(day.day)}: ${day.games} ${plural(day.games, GAMES)}`;
  const w = text.length * 7 + 16;
  const left = Math.min(Math.max(x - w / 2, PAD.left), W - PAD.right - w);
  const top = Math.max(y - 30, 0);
  return (
    <g className="adm-chart__tip" pointerEvents="none">
      <rect x={left} y={top} width={w} height={22} rx={4} />
      <text x={left + w / 2} y={top + 11}>
        {text}
      </text>
    </g>
  );
}

/** Причины завершения: горизонтальные полосы, длина — доля от самой частой причины. */
function EndReasons({ reasons }) {
  if (!reasons.length) return <p className="muted">Завершённых партий пока нет.</p>;
  const total = reasons.reduce((sum, r) => sum + r.count, 0);
  const max = Math.max(...reasons.map((r) => r.count));
  return (
    <ul className="adm-reasons">
      {reasons.map((r) => (
        <li key={r.reason} className="adm-reasons__row">
          <span className="adm-reasons__label">{capitalize(reasonText(r.reason))}</span>
          <span className="adm-reasons__track">
            <span className="adm-reasons__bar" style={{ width: `${(r.count / max) * 100}%` }} />
          </span>
          <span className="adm-reasons__value">
            {r.count} <span className="muted">· {Math.round((r.count / total) * 100)}%</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
