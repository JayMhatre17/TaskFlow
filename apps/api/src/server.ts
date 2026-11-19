import "dotenv/config";
import { apiRuntimeConfig } from "./config/api-runtime-config.js";
import app from "./app.js";

const PORT = apiRuntimeConfig.port;

app.listen(PORT, () => {
  console.log(`Server running on port http://localhost:${PORT}`);
});
