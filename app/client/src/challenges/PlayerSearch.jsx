import { useEffect, useId, useRef, useState } from "react";
import { challengesApi } from "../api/challenges.js";
import { OnlineDot } from "./parts.jsx";

const DEBOUNCE_MS = 250;

/** Результаты поиска игроков по имени с задержкой после ввода: {results, loading, error}. */
function useUserSearch(text) {
  const [state, setState] = useState({ results: [], loading: false, error: null });
  const seq = useRef(0);
  useEffect(() => {
    const q = text.trim();
    const id = ++seq.current;
    if (!q) {
      setState({ results: [], loading: false, error: null });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true }));
    const timer = setTimeout(async () => {
      try {
        const results = await challengesApi.searchUsers(q);
        if (id === seq.current) setState({ results, loading: false, error: null });
      } catch (error) {
        if (id === seq.current) setState({ results: [], loading: false, error });
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return state;
}

/**
 * Поле поиска соперника с автодополнением. Игрока не в сети выбрать нельзя:
 * сервер принимает вызов только тому, кто сейчас на сайте.
 */
export default function PlayerSearch({ onPick }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const { results, loading, error } = useUserSearch(text);
  const listId = useId();
  const q = text.trim();

  useEffect(() => setActive(0), [results]);

  const pick = (u) => {
    if (!u?.online) return;
    onPick(u);
    setText("");
  };

  const onKeyDown = (e) => {
    if (!results.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === "Escape") {
      setText("");
    }
  };

  return (
    <div className="psearch">
      <input
        className="input"
        type="search"
        placeholder="Имя игрока"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Найти игрока по имени"
        autoComplete="off"
      />
      {q && (
        <ul className="psearch__list" id={listId} role="listbox">
          {results.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === active} aria-disabled={!u.online}>
              <button
                type="button"
                className={"psearch__item" + (i === active ? " psearch__item--active" : "")}
                disabled={!u.online}
                title={u.online ? `Бросить вызов: ${u.username}` : "Игрок не в сети — вызвать нельзя"}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(u)}
              >
                <OnlineDot online={u.online} />
                <span className="psearch__name">{u.username}</span>
                <span className="muted">{u.rating}</span>
                {!u.online && <span className="psearch__hint">не в сети</span>}
              </button>
            </li>
          ))}
          {!loading && !error && results.length === 0 && <li className="psearch__empty muted">Никого не нашли</li>}
          {error && <li className="psearch__empty error-text">{error.message}</li>}
        </ul>
      )}
    </div>
  );
}
