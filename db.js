const sql = require('mssql');
require('dotenv').config();

const config = {
	user: process.env.DB_USER,
	password: process.env.DB_PASSWORD,
	server: process.env.DB_SERVER,
	database: process.env.DB_NAME,
	port: parseInt(process.env.DB_PORT, 10) || 1433,
	options: {
		encrypt: false,
		trustServerCertificate: true
	},
	pool: {
		max: 10,
		min: 0,
		idleTimeoutMillis: 30000
	}
};

const poolPromise = sql.connect(config)
	.then(pool => {
		console.log('Successfully connected to MS SQL Server');
		return pool;
	})
	.catch(err => {
		console.error('Database connection failed:', err);
		process.exit(1);
	});

module.exports = {
	sql,
	poolPromise
};
