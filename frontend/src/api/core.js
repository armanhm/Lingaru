import client from "./client";

export const getMistakesByPoint = ({ days = 30 } = {}) =>
  client.get("/core/mistakes/by-point/", { params: { days } });
