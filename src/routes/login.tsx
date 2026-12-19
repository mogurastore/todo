import { Hono } from "hono";
import { getSession } from "../middleware/session";
import { LoginPage } from "../views/auth";

const app = new Hono();

app.get("/login", async (c) => {
  const session = await getSession(c);
  if (session?.user) {
    return c.redirect("/");
  }
  return c.render(<LoginPage />);
});

export default app;
