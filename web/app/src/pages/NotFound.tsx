import { Link } from "react-router";

export default function NotFound() {
  return (
    <section>
      <h1>Not found</h1>
      <p>
        There is no page here. Try the <Link to="/">search</Link>.
      </p>
    </section>
  );
}
