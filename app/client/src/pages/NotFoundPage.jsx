import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <div className="page page--narrow center-card">
      <div className="card waiting">
        <div className="big-code">404</div>
        <h1>Страница не найдена</h1>
        <p className="muted">Такой страницы нет — возможно, ссылка устарела.</p>
        <Link className="btn btn--primary" to="/">
          На главную
        </Link>
      </div>
    </div>
  );
}
