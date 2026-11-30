// PM2 process file (server without Docker). From the repository root, after `npx nx run api:build`:
//   pm2 start ecosystem.config.cjs && pm2 save
// Settings come from .env.production (ENV_FILE); see docs/deployment.md, section "PM2".

module.exports = {
  apps: [
    {
      name: 'polaris-api',
      script: 'dist/apps/api/main.cjs',
      cwd: __dirname,
      // One instance: the cron scheduler and the socket.io rooms expect a single process.
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production',
        ENV_FILE: `${__dirname}/.env.production`,
      },
      // BullMQ workers get time to finish the current job on restart.
      kill_timeout: 60_000,
      max_memory_restart: '1G',
      restart_delay: 5_000,
      out_file: `${__dirname}/logs/api.out.log`,
      error_file: `${__dirname}/logs/api.err.log`,
      time: true,
    },
  ],
};
