import "../styles/admin.css";

/** Плашка аннулированной партии: причина от администратора; итог и рейтинг не учитываются. */
export default function AnnulNote({ reason, card = false }) {
  return (
    <div className={"annul-note" + (card ? " annul-note--card" : "")} role="note">
      <div>
        <b>Партия аннулирована администратором</b>
        {reason && <>: {reason}</>}
      </div>
      <div className="annul-note__sub">Итог не засчитан, рейтинг игроков не изменился.</div>
    </div>
  );
}
