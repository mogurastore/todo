import { Hono } from "hono";
import type { SessionUser } from "./middleware/session";
import { renderer } from "./renderer";
import consent from "./routes/consent";
import login from "./routes/login";
import plan from "./routes/plan";
import system from "./routes/system";
import todos from "./routes/todos";
import { ErrorPage } from "./views/layout";

const app = new Hono<{ Variables: { user: SessionUser } }>();

app.use(renderer);

app.route("/", login);
app.route("/", consent);
app.route("/", todos);
app.route("/", plan);
app.route("/", system);

app.onError((err, c) => {
  console.error("unhandled error", err);
  c.status(500);
  return c.render(<ErrorPage />);
});

export default app;
