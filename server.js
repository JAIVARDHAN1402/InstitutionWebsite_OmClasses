// Local server: npm start
const app = require('./src/app');
const { ready } = require('./src/db');

const PORT = Number(process.env.PORT) || 3000;
ready
  .then(() => app.listen(PORT, () => console.log(`Om Classes running at http://localhost:${PORT}`)))
  .catch((e) => { console.error('Could not open the database:', e.message); process.exit(1); });
