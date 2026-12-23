module.exports = {
  apps: [
    {
      name: "jarvis",
      script: "./src/index.js",
      cwd: __dirname,
      watch: true,
      ignore_watch: [
        "node_modules",
        ".git",
        ".env",
        ".env.*",
        "logs",
        "*.log",
        "*.md",
        ".gitignore",
        "package.json",
        "package-lock.json",
        "ecosystem.config.cjs",
      ],
      watch_delay: 1000,
    },
  ],
};
