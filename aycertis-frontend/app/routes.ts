import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  route("/login", "routes/login.tsx"),
  index("routes/home.tsx"),
  route("/inventory", "routes/inventory.tsx"),
  route("/orders", "routes/orders.tsx"),
  route("/purchase-orders", "routes/purchase-orders.tsx"),
  route("/reports", "routes/reports.tsx"),
] satisfies RouteConfig;
