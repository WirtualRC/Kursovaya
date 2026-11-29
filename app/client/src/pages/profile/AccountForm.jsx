import { useState } from "react";
import { authApi } from "../../api/index.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { ErrorBox } from "../../components/common.jsx";

const MIN_PASSWORD = 6;

/** Смена адреса электронной почты и пароля (нужен текущий пароль). */
export default function AccountForm({ email }) {
  const { setUser } = useAuth();
  const [form, setForm] = useState({ email: email ?? "", password: "", confirm: "", current: "" });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (field) => (e) => {
    setForm({ ...form, [field]: e.target.value });
    setDone(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    const changes = { current_password: form.current };
    if (form.email.trim() && form.email.trim() !== email) changes.email = form.email.trim();
    if (form.password) {
      if (form.password.length < MIN_PASSWORD) return setError(`Пароль — не короче ${MIN_PASSWORD} символов`);
      if (form.password !== form.confirm) return setError("Пароли не совпадают");
      changes.new_password = form.password;
    }
    if (!changes.email && !changes.new_password) return setError("Нечего сохранять: адрес и пароль не изменены");
    setBusy(true);
    try {
      setUser(await authApi.update(changes));
      setForm((f) => ({ ...f, password: "", confirm: "", current: "" }));
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form card" onSubmit={submit}>
      <h2>Учётная запись</h2>
      <label className="field">
        <span>Адрес электронной почты</span>
        <input className="input" type="email" value={form.email} onChange={set("email")} autoComplete="email" />
      </label>
      <div className="form__row">
        <label className="field">
          <span>Новый пароль</span>
          <input className="input" type="password" value={form.password} onChange={set("password")} autoComplete="new-password" />
        </label>
        <label className="field">
          <span>Повторите пароль</span>
          <input className="input" type="password" value={form.confirm} onChange={set("confirm")} autoComplete="new-password" />
        </label>
      </div>
      <label className="field">
        <span>Текущий пароль</span>
        <input className="input" type="password" value={form.current} onChange={set("current")} required autoComplete="current-password" />
      </label>
      {error && <ErrorBox>{error}</ErrorBox>}
      {done && <div className="ok-box">Изменения сохранены.</div>}
      <div className="form__actions">
        <button className="btn btn--primary" disabled={busy}>
          Сохранить
        </button>
      </div>
    </form>
  );
}
