const express = require('express');
const { sql, poolPromise } = require('./db');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

async function ensureSeedData() {
	const pool = await poolPromise;

	const riderCount = await pool.request().query(`SELECT COUNT(*) AS count FROM Riders`);
	if (riderCount.recordset[0].count === 0) {
		await pool.request().query(`
			INSERT INTO Riders (FullName, PhoneNumber, IsAvailable, CurrentLocation)
			VALUES
				('John Doe', '0710000001', 0, 'Nairobi CBD'),
				('Jane Smith', '0710000002', 0, 'Westlands'),
				('Sam O.', '0710000003', 1, 'Kilimani');
		`);
	}

	const orderCount = await pool.request().query(`SELECT COUNT(*) AS count FROM Orders`);
	if (orderCount.recordset[0].count === 0) {
		await pool.request().query(`
			INSERT INTO Orders (CustomerName, DeliveryAddress, OrderDate)
			VALUES
				('Customer A', 'Nairobi CBD', GETDATE()),
				('Customer B', 'Westlands', GETDATE()),
				('Customer C', 'Kilimani', GETDATE());
		`);
	}

	const dispatchCount = await pool.request().query(`SELECT COUNT(*) AS count FROM Dispatches`);
	if (dispatchCount.recordset[0].count === 0) {
		await pool.request().query(`
			INSERT INTO Dispatches (OrderID, RiderID, DispatchStatus, AssignedAt, CompletedAt)
			SELECT TOP 1 OrderID, RiderID, 'In Transit', GETDATE(), NULL
			FROM Orders o
			JOIN Riders r ON r.FullName = 'John Doe'
			ORDER BY OrderID;
		`);
	}
}

async function fetchDispatches() {
	const pool = await poolPromise;
	const result = await pool.request().query(`
		SELECT
			d.DispatchID AS id,
			r.FullName AS rider,
			d.DispatchStatus AS status,
			o.DeliveryAddress AS destination
		FROM Dispatches d
		INNER JOIN Riders r ON r.RiderID = d.RiderID
		INNER JOIN Orders o ON o.OrderID = d.OrderID
		ORDER BY d.DispatchID;
	`);
	return result.recordset;
}

app.get('/api/dispatches', async (req, res) => {
	try {
		const data = await fetchDispatches();
		res.json({ success: true, data });
	} catch (error) {
		console.error(error);
		res.status(500).json({ success: false, error: 'Failed to fetch dispatches.' });
	}
});

app.get('/api/riders/availability', async (req, res) => {
	try {
		const pool = await poolPromise;
		const result = await pool.request().query(`
			SELECT
				RiderID AS id,
				FullName AS name,
				IsAvailable AS isAvailable,
				CurrentLocation AS currentLocation
			FROM Riders
			ORDER BY RiderID;
		`);
		res.json({ success: true, data: result.recordset });
	} catch (error) {
		console.error(error);
		res.status(500).json({ success: false, error: 'Failed to fetch rider availability.' });
	}
});

app.post('/api/dispatches/assign', async (req, res) => {
	const { destination } = req.body;

	if (!destination) {
		return res.status(400).json({ success: false, error: 'Destination is required.' });
	}

	try {
		const pool = await poolPromise;
		const riderResult = await pool.request().query(`
			SELECT TOP 1 RiderID, FullName
			FROM Riders
			WHERE IsAvailable = 1
			ORDER BY RiderID;
		`);

		if (riderResult.recordset.length === 0) {
			return res.status(400).json({ success: false, error: 'No riders currently available.' });
		}

		const rider = riderResult.recordset[0];
		const orderResult = await pool.request().query(`
			INSERT INTO Orders (CustomerName, DeliveryAddress, OrderDate)
			VALUES ('Walk-in Customer', @destination, GETDATE());
			SELECT SCOPE_IDENTITY() AS orderId;
		`, {
			destination: { type: sql.VarChar, value: destination }
		});

		const orderId = orderResult.recordset[0].orderId;
		const dispatchResult = await pool.request().query(`
			INSERT INTO Dispatches (OrderID, RiderID, DispatchStatus, AssignedAt, CompletedAt)
			VALUES (@orderId, @riderId, 'Assigned', GETDATE(), NULL);
			SELECT SCOPE_IDENTITY() AS dispatchId;
		`, {
			orderId: { type: sql.Int, value: Number(orderId) },
			riderId: { type: sql.Int, value: rider.RiderID }
		});

		await pool.request().query(`
			UPDATE Riders
			SET IsAvailable = 0
			WHERE RiderID = @riderId;
		`, {
			riderId: { type: sql.Int, value: rider.RiderID }
		});

		const newDispatch = {
			id: dispatchResult.recordset[0].dispatchId,
			rider: rider.FullName,
			status: 'Assigned',
			destination
		};

		res.status(201).json({ success: true, data: newDispatch });
	} catch (error) {
		console.error(error);
		res.status(500).json({ success: false, error: 'Failed to assign rider.' });
	}
});

app.patch('/api/dispatches/:id/complete', async (req, res) => {
	try {
		const pool = await poolPromise;
		const dispatchResult = await pool.request().query(`
			SELECT d.DispatchID AS id, d.RiderID, r.FullName AS rider
			FROM Dispatches d
			INNER JOIN Riders r ON r.RiderID = d.RiderID
			WHERE d.DispatchID = @dispatchId;
		`, {
			dispatchId: { type: sql.Int, value: Number(req.params.id) }
		});

		if (dispatchResult.recordset.length === 0) {
			return res.status(404).json({ success: false, error: 'Dispatch not found.' });
		}

		const dispatch = dispatchResult.recordset[0];
		await pool.request().query(`
			UPDATE Dispatches
			SET DispatchStatus = 'Delivered', CompletedAt = GETDATE()
			WHERE DispatchID = @dispatchId;
		`, {
			dispatchId: { type: sql.Int, value: Number(req.params.id) }
		});

		await pool.request().query(`
			UPDATE Riders
			SET IsAvailable = 1
			WHERE RiderID = @riderId;
		`, {
			riderId: { type: sql.Int, value: dispatch.RiderID }
		});

		res.json({
			success: true,
			data: {
				id: dispatch.id,
				rider: dispatch.rider,
				status: 'Delivered'
			}
		});
	} catch (error) {
		console.error(error);
		res.status(500).json({ success: false, error: 'Failed to complete dispatch.' });
	}
});

async function startApp() {
	try {
		await ensureSeedData();
		app.listen(PORT, '0.0.0.0', () => console.log(`Rider Dashboard API running on http://0.0.0.0:${PORT}`));
	} catch (error) {
		console.error('Failed to start app:', error);
		process.exit(1);
	}
}

startApp();