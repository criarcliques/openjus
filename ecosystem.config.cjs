// PM2: mantém a API do OpenJus ligada. O .env fica em api/.env (fora do Git).
module.exports = {
  apps: [{
    name: 'openjus',
    cwd: __dirname + '/api',
    // executa o node direto (o container do PM2 não lida bem com ESM + top-level await)
    script: process.execPath,
    args: '--env-file-if-exists=.env server.js',
    interpreter: 'none',
    env: { NODE_ENV: 'production' },
    time: true,
    max_memory_restart: '1G',
    kill_timeout: 10000,
  }],
};
