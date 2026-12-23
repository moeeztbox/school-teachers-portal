const { openDb } = require('./db');
const { createApp } = require('./app');

const port = Number(process.env.PORT) || 3000;
createApp(openDb()).listen(port, () => console.log(`Portal running at http://localhost:${port}`));
