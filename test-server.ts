import Fastify from "fastify";

const app = Fastify({ logger: true });

app.get("/", async (req, reply) => {
  return reply.type("text/plain").send("Hello from test app");
});

app.get("/api/test", async (req, reply) => {
  return { message: "API test works" };
});

try {
  await app.listen({ port: 3391, host: "0.0.0.0" });
  console.log("Test server running on http://localhost:3391");
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
