import client from "./client";

// The signed-in learner's account. The server merges `preferences` key by key
// (a key sent as null is removed), so a page sends only the keys it changes.
export const getMe = () => client.get("/users/me/");
export const updateMe = (changes) => client.patch("/users/me/", changes);

export const changePassword = (oldPassword, newPassword) =>
  client.put("/users/change-password/", { old_password: oldPassword, new_password: newPassword });

// Answers { access, refresh }, the two tokens.
export const logIn = (username, password) => client.post("/users/login/", { username, password });

// A new account waits for an admin: { status: "pending_approval", detail, username, email }.
export const createAccount = ({ username, email, password, passwordConfirm }) =>
  client.post("/users/register/", { username, email, password, password_confirm: passwordConfirm });
