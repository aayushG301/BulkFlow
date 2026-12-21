const mongoose = require("mongoose");
const cfg = require("./config");

module.exports = async () => {
  await mongoose.connect(cfg.DB_URI, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 8000,
  });
  await Promise.all(
    Object.values(mongoose.models).map((m) =>
      m
        .syncIndexes()
        .catch((e) => console.error("[db] index sync:", e.message)),
    ),
  );
};
