import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { ErrorBox } from "../components/common.jsx";
import { PieceIcon } from "../components/icons.jsx";

// Те же ограничения, что проверяет сервер (app/API.md): имя — 3–32 буквы, цифры, «_»; пароль — от 6 символов.
const USERNAME_RE = /^[\p{L}\d_]{3,32}$/u;
const MIN_PASSWORD = 6;

function AuthCard({ title, children, footer }) {
  return (
    <div className="auth">
      <div className="auth__card card">
        <div className="auth__logo">
          <PieceIcon color="blue" size="28px" /> <PieceIcon color="red" kind="square" size="28px" />
        </div>
        <h1>{title}</h1>
        {children}
        <div className="auth__footer muted">{footer}</div>
      </div>
    </div>
  );
}

/** Отправка формы входа или регистрации: ошибка показывается у формы.
 *  После успеха пользователь уже не гость — переход делает GuestOnly. */
function useSubmit(action) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const problem = await action();
      if (problem) setError(problem);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { submit, error, busy };
}

export function LoginPage() {
  const { login } = useAuth();
  // ?next=… сохраняется при переходе между входом и регистрацией.
  const { search } = useLocation();
  const [form, setForm] = useState({ login: "", password: "" });
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const { submit, error, busy } = useSubmit(() => login(form.login.trim(), form.password));

  return (
    <AuthCard
      title="Вход"
      footer={
        <>
          Нет учётной записи? <Link to={"/register" + search}>Зарегистрироваться</Link>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Имя пользователя или адрес электронной почты</span>
          <input className="input" value={form.login} onChange={set("login")} autoComplete="username" required autoFocus />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input className="input" type="password" value={form.password} onChange={set("password")} autoComplete="current-password" required />
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <button className="btn btn--primary btn--wide" disabled={busy}>
          Войти
        </button>
      </form>
    </AuthCard>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const { search } = useLocation();
  const [form, setForm] = useState({ username: "", email: "", password: "", confirm: "" });
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const { submit, error, busy } = useSubmit(async () => {
    const username = form.username.trim();
    if (!USERNAME_RE.test(username)) return "Имя пользователя: от 3 до 32 символов — буквы, цифры и «_»";
    if (form.password.length < MIN_PASSWORD) return `Пароль — не короче ${MIN_PASSWORD} символов`;
    if (form.password !== form.confirm) return "Пароли не совпадают";
    await register(username, form.email.trim(), form.password);
    return null;
  });

  return (
    <AuthCard
      title="Регистрация"
      footer={
        <>
          Уже есть учётная запись? <Link to={"/login" + search}>Войти</Link>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Имя пользователя</span>
          <input className="input" value={form.username} onChange={set("username")} autoComplete="username" maxLength={32} required autoFocus />
        </label>
        <label className="field">
          <span>Адрес электронной почты</span>
          <input className="input" type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
        </label>
        <label className="field">
          <span>Пароль</span>
          <input className="input" type="password" value={form.password} onChange={set("password")} autoComplete="new-password" required />
        </label>
        <label className="field">
          <span>Повторите пароль</span>
          <input className="input" type="password" value={form.confirm} onChange={set("confirm")} autoComplete="new-password" required />
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <button className="btn btn--primary btn--wide" disabled={busy}>
          Зарегистрироваться
        </button>
      </form>
    </AuthCard>
  );
}
