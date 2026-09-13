CREATE TABLE Riders (
    RiderID INT IDENTITY(1,1) PRIMARY KEY,
    FullName VARCHAR(100) NOT NULL,
    PhoneNumber VARCHAR(20) NOT NULL,
    IsAvailable BIT DEFAULT 1,
    CurrentLocation VARCHAR(100) NULL
);

CREATE TABLE Orders (
    OrderID INT IDENTITY(1001,1) PRIMARY KEY,
    CustomerName VARCHAR(100) NOT NULL,
    DeliveryAddress VARCHAR(255) NOT NULL,
    OrderDate DATETIME DEFAULT GETDATE()
);

CREATE TABLE Dispatches (
    DispatchID INT IDENTITY(1,1) PRIMARY KEY,
    OrderID INT NOT NULL,
    RiderID INT NOT NULL,
    DispatchStatus VARCHAR(20) DEFAULT 'Assigned' CHECK (DispatchStatus IN ('Assigned', 'In Transit', 'Delivered', 'Cancelled')),
    AssignedAt DATETIME DEFAULT GETDATE(),
    CompletedAt DATETIME NULL,
    FOREIGN KEY (OrderID) REFERENCES Orders(OrderID),
    FOREIGN KEY (RiderID) REFERENCES Riders(RiderID)
);

GO

CREATE PROCEDURE dbo.sp_AssignRiderToOrder
    @OrderID INT,
    @RiderID INT
AS
BEGIN
    SET NOCOUNT ON;

    BEGIN TRANSACTION;
    BEGIN TRY
        -- Check if rider is currently available
        IF EXISTS (SELECT 1 FROM Riders WHERE RiderID = @RiderID AND IsAvailable = 1)
        BEGIN
            -- 1. Create Dispatch Entry
            INSERT INTO Dispatches (OrderID, RiderID, DispatchStatus, AssignedAt)
            VALUES (@OrderID, @RiderID, 'Assigned', GETDATE());

            -- 2. Mark Rider as Unavailable
            UPDATE Riders
            SET IsAvailable = 0
            WHERE RiderID = @RiderID;

            COMMIT TRANSACTION;
            SELECT 'SUCCESS' AS Status, 'Rider successfully assigned to order.' AS Message;
        END
        ELSE
        BEGIN
            ROLLBACK TRANSACTION;
            RAISERROR('Rider is not available for assignment.', 16, 1);
        END
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK TRANSACTION;
        
        THROW;
    END CATCH
END;
GO

CREATE OR ALTER TRIGGER trg_ReleaseRiderOnDelivery
ON Dispatches
AFTER UPDATE
AS
BEGIN
    -- Prevent extra result sets from interfering with SELECT statements
    SET NOCOUNT ON;

    -- Update Rider availability only if DispatchStatus transitioned to 'Delivered'
    UPDATE r
    SET r.IsAvailable = 1
    FROM Riders r
    INNER JOIN inserted i ON r.RiderID = i.RiderID
    INNER JOIN deleted d ON i.DispatchID = d.DispatchID
    WHERE i.DispatchStatus = 'Delivered'
            AND (d.DispatchStatus IS NULL OR d.DispatchStatus <> 'Delivered'); -- Ensures it triggers only on status change
END;
GO