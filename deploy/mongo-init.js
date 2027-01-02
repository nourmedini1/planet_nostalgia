// The official entrypoint runs this once on a new authenticated MongoDB volume.
db.getSiblingDB("planet_nostalgia").createUser({
  user: "planet",
  pwd: require("fs").readFileSync("/run/mongo/app", "utf8"),
  roles: [{ role: "readWrite", db: "planet_nostalgia" }],
})
