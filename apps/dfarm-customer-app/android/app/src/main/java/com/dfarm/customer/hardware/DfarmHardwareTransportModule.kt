package com.dfarm.customer.hardware

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothSocket
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.IOException
import java.util.ArrayDeque
import java.util.UUID

/**
 * Native Android hardware transport bridge for BLE (ESP32 Nordic UART),
 * USB OTG Serial enumeration, and Bluetooth SPP ESC/POS thermal printing.
 *
 * Strictly reports real Android capability/permission status and never fabricates
 * physical hardware verification or dummy sensor frames.
 */
class DfarmHardwareTransportModule(
  private val reactCtx: ReactApplicationContext
) : ReactContextBaseJavaModule(reactCtx), LifecycleEventListener {

  private data class PendingGattWrite(
    val bytes: ByteArray,
    val promise: Promise
  )

  private val mainHandler = Handler(Looper.getMainLooper())
  private val gattWriteLock = Any()
  private val pendingWrites = ArrayDeque<PendingGattWrite>()
  private var writeInFlight = false
  private var activeWritePromise: Promise? = null
  private var activeConnectPromise: Promise? = null
  private var connectTimeoutRunnable: Runnable? = null
  private var activeGatt: BluetoothGatt? = null
  private var activeTxChar: BluetoothGattCharacteristic? = null
  private var activeTxCharUuid: UUID? = null
  private var activeRxChar: BluetoothGattCharacteristic? = null
  private var isGattConnected = false
  private var areNotificationsSubscribed = false
  private var activeScanCallback: ScanCallback? = null
  private var activeScanPromise: Promise? = null
  private var scanTimeoutRunnable: Runnable? = null
  private val foundScanDevices = linkedMapOf<String, WritableMap>()
  private var activePrinterSocket: BluetoothSocket? = null
  private var activeBleAddress: String? = null
  private var isScanning = false

  companion object {
    const val NAME = "DfarmHardwareTransport"
    private const val ACTION_USB_PERMISSION = "com.dfarm.customer.USB_PERMISSION"
    private const val MAX_KEYPAD_CMD_BYTES = 32
    private const val GATT_CONNECT_TIMEOUT_MS = 15000L
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    private val NUS_SERVICE_UUID: UUID = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e")
    private val NUS_RX_CHAR_UUID: UUID = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e")
    private val KEYPAD_CMD_REGEX = Regex("^KEY\\|[1-9][0-9]{0,9}\\|(MODE|UP|DOWN|OK)$")
  }

  init {
    reactCtx.addLifecycleEventListener(this)
  }

  override fun getName(): String = NAME

  private fun emitEvent(eventName: String, params: WritableMap) {
    if (!reactCtx.hasActiveReactInstance()) return
    reactCtx
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(eventName, params)
  }

  private fun hasPermission(permission: String): Boolean {
    return ContextCompat.checkSelfPermission(reactCtx, permission) == PackageManager.PERMISSION_GRANTED
  }

  private fun hasLocationPermission(): Boolean {
    return hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
      (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
        hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION))
  }

  private fun hasBleScanPermission(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      hasPermission(Manifest.permission.BLUETOOTH_SCAN)
    } else {
      hasLocationPermission()
    }
  }

  private fun hasBleConnectPermission(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      hasPermission(Manifest.permission.BLUETOOTH_CONNECT)
    } else {
      hasPermission(Manifest.permission.BLUETOOTH)
    }
  }

  private fun getBluetoothAdapter(): BluetoothAdapter? {
    val manager = reactCtx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    return manager?.adapter
  }

  @ReactMethod
  fun getTransportCapabilities(promise: Promise) {
    try {
      val pm = reactCtx.packageManager
      val hasBleFeature = pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
      val hasUsbHostFeature = pm.hasSystemFeature(PackageManager.FEATURE_USB_HOST)
      val btAdapter = getBluetoothAdapter()
      val btEnabled = btAdapter != null && btAdapter.isEnabled

      val map = Arguments.createMap().apply {
        putBoolean("bleNativeModuleAvailable", hasBleFeature && btAdapter != null)
        putBoolean("usbSerialNativeModuleAvailable", hasUsbHostFeature)
        putBoolean("bluetoothPrinterNativeModuleAvailable", btAdapter != null)
        putBoolean("bluetoothEnabled", btEnabled)
        putBoolean("hasBleScanPermission", hasBleScanPermission())
        putBoolean("hasBleConnectPermission", hasBleConnectPermission())
        putBoolean("hasLocationPermission", hasLocationPermission())
        putBoolean("verifiedOnPhysicalHardware", false)
        putString("activeBleAddress", activeBleAddress)
        putBoolean("bleNotificationsSubscribed", isGattConnected && areNotificationsSubscribed)
        putBoolean("bleRxWriteAvailable", isGattConnected && areNotificationsSubscribed && activeRxChar != null)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("CAPABILITIES_ERROR", e.message ?: "Failed to read native capabilities", e)
    }
  }

  @ReactMethod
  fun listUsbSerialDevices(requestPermissionForDeviceId: Int, promise: Promise) {
    try {
      if (!reactCtx.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)) {
        promise.reject("USB_HOST_UNSUPPORTED", "Android device does not report USB Host OTG support.")
        return
      }
      val usbManager = reactCtx.getSystemService(Context.USB_SERVICE) as? UsbManager
      if (usbManager == null) {
        promise.reject("USB_SERVICE_UNAVAILABLE", "Android UsbManager system service unavailable.")
        return
      }

      val devices = usbManager.deviceList
      val list = Arguments.createArray()
      for ((_, dev: UsbDevice) in devices) {
        val permitted = usbManager.hasPermission(dev)
        if (!permitted && requestPermissionForDeviceId > 0 && dev.deviceId == requestPermissionForDeviceId) {
          val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_IMMUTABLE
          } else {
            0
          }
          val intent = Intent(ACTION_USB_PERMISSION).setPackage(reactCtx.packageName)
          val pi = PendingIntent.getBroadcast(reactCtx, dev.deviceId, intent, flags)
          usbManager.requestPermission(dev, pi)
        }
        val item = Arguments.createMap().apply {
          putInt("deviceId", dev.deviceId)
          putInt("vendorId", dev.vendorId)
          putInt("productId", dev.productId)
          putString("deviceName", dev.deviceName)
          putInt("interfaceCount", dev.interfaceCount)
          putBoolean("hasPermission", permitted)
        }
        list.pushMap(item)
      }
      promise.resolve(list)
    } catch (e: Exception) {
      promise.reject("USB_ENUMERATION_FAILED", e.message ?: "Failed to list USB OTG devices", e)
    }
  }

  private fun cancelConnectTimeout() {
    connectTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    connectTimeoutRunnable = null
  }

  private fun settleConnectPromiseSuccess(address: String, rxAvailable: Boolean) {
    val promise = activeConnectPromise ?: return
    activeConnectPromise = null
    cancelConnectTimeout()
    val res = Arguments.createMap().apply {
      putBoolean("connected", true)
      putString("address", address)
      putBoolean("notificationsSubscribed", true)
      putBoolean("rxCharacteristicAvailable", rxAvailable)
    }
    try {
      promise.resolve(res)
    } catch (_: Exception) {
    }
  }

  private fun settleConnectPromiseError(code: String, message: String) {
    val promise = activeConnectPromise ?: return
    activeConnectPromise = null
    cancelConnectTimeout()
    try {
      promise.reject(code, message)
    } catch (_: Exception) {
    }
  }

  private fun recordScanResult(result: ScanResult) {
    val dev = result.device ?: return
    val addr = dev.address ?: return
    val serviceUuids = Arguments.createArray()
    result.scanRecord?.serviceUuids?.forEach { parcelUuid ->
      serviceUuids.pushString(parcelUuid.uuid.toString().lowercase())
    }
    val advertisedName = result.scanRecord?.deviceName
    val deviceName = if (hasBleConnectPermission()) {
      try {
        dev.name
      } catch (_: SecurityException) {
        null
      }
    } else {
      null
    }
    synchronized(foundScanDevices) {
      val prevName = foundScanDevices[addr]?.getString("name")
      val resolvedName = when {
        !deviceName.isNullOrBlank() -> deviceName
        !advertisedName.isNullOrBlank() -> advertisedName
        !prevName.isNullOrBlank() -> prevName
        else -> "Unnamed BLE"
      }
      val entry = Arguments.createMap().apply {
        putString("address", addr)
        putString("name", resolvedName)
        putInt("rssi", result.rssi)
        putArray("serviceUuids", serviceUuids)
      }
      foundScanDevices[addr] = entry
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun scanBleGattDevices(timeoutMs: Int, promise: Promise) {
    if (!hasBleScanPermission()) {
      promise.reject("PERMISSION_DENIED", "Bluetooth scan permission is required before scanning BLE devices.")
      return
    }
    val adapter = getBluetoothAdapter()
    if (adapter == null || !adapter.isEnabled) {
      promise.reject("BLUETOOTH_DISABLED", "Bluetooth adapter is disabled or unavailable.")
      return
    }
    val scanner = adapter.bluetoothLeScanner
    if (scanner == null) {
      promise.reject("BLE_SCANNER_UNAVAILABLE", "BLE scanner unavailable on this Android device.")
      return
    }

    stopBleScanInternal(rejectCode = "BLE_SCAN_CANCELLED", rejectMessage = "Previous BLE scan replaced by a new scan.")
    synchronized(foundScanDevices) {
      foundScanDevices.clear()
    }
    val boundedTimeout = timeoutMs.coerceIn(1000, 15000).toLong()

    lateinit var callback: ScanCallback
    callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        if (callback !== activeScanCallback) return
        recordScanResult(result)
      }

      override fun onBatchScanResults(results: MutableList<ScanResult>) {
        if (callback !== activeScanCallback) return
        results.forEach { recordScanResult(it) }
      }

      override fun onScanFailed(errorCode: Int) {
        if (callback !== activeScanCallback) return
        stopBleScanInternal(
          rejectCode = "BLE_SCAN_FAILED",
          rejectMessage = "Android BLE scan failed with errorCode=$errorCode"
        )
      }
    }

    val timeoutRunnable = Runnable {
      if (callback !== activeScanCallback || !isScanning) return@Runnable
      val resultsSnapshot: List<WritableMap>
      synchronized(foundScanDevices) {
        resultsSnapshot = foundScanDevices.values.toList()
        foundScanDevices.clear()
      }
      val resolvedPromise = activeScanPromise
      activeScanPromise = null
      stopBleScanInternal()
      if (resolvedPromise != null) {
        val arr = Arguments.createArray()
        resultsSnapshot.forEach { arr.pushMap(it) }
        try {
          resolvedPromise.resolve(arr)
        } catch (_: Exception) {
        }
      }
    }

    try {
      activeScanCallback = callback
      activeScanPromise = promise
      scanTimeoutRunnable = timeoutRunnable
      isScanning = true
      val settings = ScanSettings.Builder()
        .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
        .build()
      scanner.startScan(null, settings, callback)
      mainHandler.postDelayed(timeoutRunnable, boundedTimeout)
    } catch (e: SecurityException) {
      stopBleScanInternal(rejectCode = "PERMISSION_DENIED", rejectMessage = e.message ?: "BLE scan security exception")
    } catch (e: Exception) {
      stopBleScanInternal(rejectCode = "BLE_SCAN_ERROR", rejectMessage = e.message ?: "BLE scan error")
    }
  }

  @SuppressLint("MissingPermission")
  private fun stopBleScanInternal(rejectCode: String? = null, rejectMessage: String? = null) {
    scanTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
    scanTimeoutRunnable = null
    val cb = activeScanCallback
    val pendingPromise = activeScanPromise
    activeScanCallback = null
    activeScanPromise = null
    val wasScanning = isScanning
    isScanning = false
    if (cb != null && wasScanning) {
      val adapter = getBluetoothAdapter()
      try {
        if (hasBleScanPermission()) {
          adapter?.bluetoothLeScanner?.stopScan(cb)
        }
      } catch (_: Exception) {
      }
    }
    if (pendingPromise != null && rejectCode != null) {
      try {
        pendingPromise.reject(rejectCode, rejectMessage ?: "BLE scan cancelled.")
      } catch (_: Exception) {
      }
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun connectBleGattDevice(address: String, serviceUuidStr: String, txCharUuidStr: String, promise: Promise) {
    val defaultRx = if (serviceUuidStr.equals(NUS_SERVICE_UUID.toString(), ignoreCase = true)) {
      NUS_RX_CHAR_UUID.toString()
    } else {
      null
    }
    connectBleGattInternal(address, serviceUuidStr, txCharUuidStr, defaultRx, promise)
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun connectBleGattDeviceWithRx(
    address: String,
    serviceUuidStr: String,
    txCharUuidStr: String,
    rxCharUuidStr: String,
    promise: Promise
  ) {
    connectBleGattInternal(address, serviceUuidStr, txCharUuidStr, rxCharUuidStr, promise)
  }

  @SuppressLint("MissingPermission")
  private fun connectBleGattInternal(
    address: String,
    serviceUuidStr: String,
    txCharUuidStr: String,
    rxCharUuidStr: String?,
    promise: Promise
  ) {
    if (!hasBleConnectPermission()) {
      promise.reject("PERMISSION_DENIED", "BLUETOOTH_CONNECT permission is required.")
      return
    }
    val adapter = getBluetoothAdapter()
    if (adapter == null || !adapter.isEnabled) {
      promise.reject("BLUETOOTH_DISABLED", "Bluetooth is disabled.")
      return
    }

    val cleanAddress = address.trim()
    val device: BluetoothDevice = try {
      adapter.getRemoteDevice(cleanAddress)
    } catch (e: IllegalArgumentException) {
      promise.reject("INVALID_BLUETOOTH_ADDRESS", "Invalid Bluetooth MAC address: $cleanAddress", e)
      return
    }

    val serviceUuid: UUID
    val txCharUuid: UUID
    val rxCharUuid: UUID?
    try {
      serviceUuid = UUID.fromString(serviceUuidStr.trim())
      txCharUuid = UUID.fromString(txCharUuidStr.trim())
      rxCharUuid = if (!rxCharUuidStr.isNullOrBlank()) UUID.fromString(rxCharUuidStr.trim()) else null
    } catch (e: IllegalArgumentException) {
      promise.reject("INVALID_GATT_UUID", "Invalid GATT service or characteristic UUID.", e)
      return
    }

    // Stop any active LE scan before connecting GATT to avoid Android radio contention.
    stopBleScanInternal(
      rejectCode = "BLE_SCAN_CANCELLED",
      rejectMessage = "BLE scan stopped to connect to $cleanAddress."
    )
    disconnectBleInternal(rejectPendingConnect = true, cancelReason = "Superseded by a new BLE connection request.")

    activeTxCharUuid = txCharUuid
    activeConnectPromise = promise

    val gattCallback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (gatt !== activeGatt) return

        if (status != BluetoothGatt.GATT_SUCCESS) {
          disconnectBleInternal(rejectPendingConnect = false)
          val evt = Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
            putInt("status", status)
          }
          emitEvent("dfarmHardwareState", evt)
          settleConnectPromiseError("BLE_CONNECT_FAILED", "GATT connection failed with status=$status")
          return
        }

        if (newState == BluetoothProfile.STATE_CONNECTED) {
          activeBleAddress = cleanAddress
          isGattConnected = true
          areNotificationsSubscribed = false
          val evt = Arguments.createMap().apply {
            putString("state", "DISCOVERING_SERVICES")
            putString("address", cleanAddress)
          }
          emitEvent("dfarmHardwareState", evt)
          val discoveryStarted = try {
            gatt.discoverServices()
          } catch (e: SecurityException) {
            disconnectBleInternal(rejectPendingConnect = false)
            emitEvent("dfarmHardwareState", Arguments.createMap().apply {
              putString("state", "ERROR")
              putString("address", cleanAddress)
            })
            settleConnectPromiseError("PERMISSION_DENIED", e.message ?: "Missing permission for service discovery.")
            return
          }
          if (!discoveryStarted) {
            disconnectBleInternal(rejectPendingConnect = false)
            emitEvent("dfarmHardwareState", Arguments.createMap().apply {
              putString("state", "ERROR")
              putString("address", cleanAddress)
            })
            settleConnectPromiseError("GATT_DISCOVERY_FAILED", "Failed to start GATT service discovery.")
          }
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
          val wasPending = activeConnectPromise != null
          disconnectBleInternal(rejectPendingConnect = false)
          val evt = Arguments.createMap().apply {
            putString("state", "DISCONNECTED")
            putString("address", cleanAddress)
          }
          emitEvent("dfarmHardwareState", evt)
          if (wasPending) {
            settleConnectPromiseError(
              "BLE_CONNECT_FAILED",
              "GATT disconnected before notification subscription completed."
            )
          }
        }
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        if (gatt !== activeGatt) return

        if (status != BluetoothGatt.GATT_SUCCESS) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
            putInt("status", status)
          })
          settleConnectPromiseError("GATT_DISCOVERY_FAILED", "Service discovery failed with status=$status")
          return
        }

        val service = gatt.getService(serviceUuid)
        if (service == null) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_SERVICE_MISSING", "Nordic UART service ($serviceUuid) not found on device.")
          return
        }

        val txChar = service.getCharacteristic(txCharUuid)
        if (txChar == null) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_CHARACTERISTIC_MISSING", "Nordic UART TX characteristic ($txCharUuid) not found on device.")
          return
        }

        val supportsNotify = (txChar.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0
        if (!supportsNotify) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_NOTIFY_UNSUPPORTED", "Nordic UART TX characteristic does not advertise NOTIFY capability.")
          return
        }

        val descriptor = txChar.getDescriptor(CCCD_UUID)
        if (descriptor == null) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_CCCD_MISSING", "CCCD descriptor (0x2902) not found on Nordic UART TX characteristic.")
          return
        }

        activeTxChar = txChar
        val candidateRx = if (rxCharUuid != null) service.getCharacteristic(rxCharUuid) else null
        activeRxChar = if (
          candidateRx != null &&
          ((candidateRx.properties and BluetoothGattCharacteristic.PROPERTY_WRITE) != 0 ||
            (candidateRx.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0)
        ) {
          candidateRx
        } else {
          null
        }

        val localNotifyOk = try {
          gatt.setCharacteristicNotification(txChar, true)
        } catch (e: SecurityException) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("PERMISSION_DENIED", e.message ?: "Missing permission enabling TX notifications.")
          return
        }
        if (!localNotifyOk) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_NOTIFICATION_ENABLE_FAILED", "Android BluetoothGatt failed to enable local TX notifications.")
          return
        }

        val started = try {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gatt.writeDescriptor(descriptor, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothStatusCodes.SUCCESS
          } else {
            @Suppress("DEPRECATION")
            descriptor.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            @Suppress("DEPRECATION")
            gatt.writeDescriptor(descriptor)
          }
        } catch (e: SecurityException) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("PERMISSION_DENIED", e.message ?: "Missing permission writing CCCD descriptor.")
          return
        } catch (_: Exception) {
          false
        }

        if (!started) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError("GATT_CCCD_WRITE_FAILED", "Failed to start CCCD (0x2902) notification write on device.")
        }
      }

      override fun onDescriptorWrite(
        gatt: BluetoothGatt,
        descriptor: BluetoothGattDescriptor,
        status: Int
      ) {
        if (gatt !== activeGatt) return
        if (descriptor.uuid != CCCD_UUID) return
        if (descriptor.characteristic != null && descriptor.characteristic.uuid != txCharUuid) return

        if (status != BluetoothGatt.GATT_SUCCESS) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
            putInt("status", status)
          })
          settleConnectPromiseError("GATT_CCCD_WRITE_FAILED", "CCCD notification enable failed with status=$status")
          return
        }

        areNotificationsSubscribed = true
        val rxAvailable = activeRxChar != null

        emitEvent("dfarmHardwareState", Arguments.createMap().apply {
          putString("state", "NOTIFICATIONS_READY")
          putString("address", cleanAddress)
          putBoolean("notificationsSubscribed", true)
          putBoolean("rxCharacteristicAvailable", rxAvailable)
        })
        emitEvent("dfarmHardwareState", Arguments.createMap().apply {
          putString("state", "CONNECTED")
          putString("address", cleanAddress)
          putBoolean("notificationsSubscribed", true)
          putBoolean("rxCharacteristicAvailable", rxAvailable)
        })
        settleConnectPromiseSuccess(cleanAddress, rxAvailable)

        try {
          gatt.requestMtu(247)
        } catch (_: Exception) {
        }
      }

      override fun onCharacteristicWrite(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
      ) {
        if (gatt !== activeGatt) return
        val currentPromise: Promise?
        synchronized(gattWriteLock) {
          currentPromise = activeWritePromise
          activeWritePromise = null
          writeInFlight = false
        }
        if (currentPromise != null) {
          if (status == BluetoothGatt.GATT_SUCCESS) {
            val res = Arguments.createMap().apply {
              putBoolean("written", true)
              putInt("status", status)
            }
            currentPromise.resolve(res)
          } else {
            currentPromise.reject("GATT_WRITE_FAILED", "BLE NUS RX write failed with status=$status")
          }
        }
        drainGattWriteQueue()
      }

      override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        if (gatt !== activeGatt) return
        val evt = Arguments.createMap().apply {
          putString("state", "MTU_CHANGED")
          putString("address", cleanAddress)
          putInt("mtu", mtu)
          putInt("status", status)
        }
        emitEvent("dfarmHardwareState", evt)
      }

      override fun onCharacteristicChanged(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        value: ByteArray
      ) {
        if (gatt !== activeGatt) return
        if (characteristic.uuid != txCharUuid) return
        val evt = Arguments.createMap().apply {
          putString("address", cleanAddress)
          putString("base64Payload", Base64.encodeToString(value, Base64.NO_WRAP))
        }
        emitEvent("dfarmBleDataFrame", evt)
      }

      @Deprecated("Deprecated in API 33")
      override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
          if (gatt !== activeGatt) return
          if (characteristic.uuid != txCharUuid) return
          @Suppress("DEPRECATION")
          val bytes = characteristic.value ?: return
          val evt = Arguments.createMap().apply {
            putString("address", cleanAddress)
            putString("base64Payload", Base64.encodeToString(bytes, Base64.NO_WRAP))
          }
          emitEvent("dfarmBleDataFrame", evt)
        }
      }
    }

    try {
      val connectingEvt = Arguments.createMap().apply {
        putString("state", "CONNECTING")
        putString("address", cleanAddress)
      }
      emitEvent("dfarmHardwareState", connectingEvt)
      val gatt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        device.connectGatt(reactCtx, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
      } else {
        device.connectGatt(reactCtx, false, gattCallback)
      }
      if (gatt == null) {
        activeConnectPromise = null
        activeTxCharUuid = null
        promise.reject("BLE_CONNECT_FAILED", "Android BluetoothDevice.connectGatt returned null.")
        return
      }
      activeGatt = gatt
      val timeout = Runnable {
        if (activeGatt === gatt && activeConnectPromise != null) {
          disconnectBleInternal(rejectPendingConnect = false)
          emitEvent("dfarmHardwareState", Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
          })
          settleConnectPromiseError(
            "BLE_CONNECT_TIMEOUT",
            "Timed out waiting for GATT connection, service discovery, and CCCD (0x2902) notification confirmation."
          )
        }
      }
      connectTimeoutRunnable = timeout
      mainHandler.postDelayed(timeout, GATT_CONNECT_TIMEOUT_MS)
    } catch (e: SecurityException) {
      disconnectBleInternal(rejectPendingConnect = false)
      settleConnectPromiseError("PERMISSION_DENIED", e.message ?: "Missing BLE permission")
    } catch (e: Exception) {
      disconnectBleInternal(rejectPendingConnect = false)
      settleConnectPromiseError("BLE_CONNECT_ERROR", e.message ?: "Failed connecting GATT")
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun writeBleGattRx(base64Payload: String, promise: Promise) {
    if (!hasBleConnectPermission()) {
      promise.reject("PERMISSION_DENIED", "BLUETOOTH_CONNECT permission is required for BLE RX writes.")
      return
    }
    if (!isGattConnected || !areNotificationsSubscribed || activeGatt == null || activeRxChar == null) {
      promise.reject("BLE_DISCONNECTED", "No active BLE NUS RX characteristic connection with confirmed notifications.")
      return
    }
    val payloadBytes = try {
      Base64.decode(base64Payload, Base64.DEFAULT)
    } catch (e: IllegalArgumentException) {
      promise.reject("INVALID_BLE_WRITE_PAYLOAD", "Invalid base64 BLE RX write payload.", e)
      return
    }
    if (payloadBytes.isEmpty() || payloadBytes.size > MAX_KEYPAD_CMD_BYTES) {
      promise.reject("INVALID_KEYPAD_COMMAND", "Keypad command byte length out of bounds.")
      return
    }
    val cmdText = String(payloadBytes, Charsets.UTF_8)
    if (!KEYPAD_CMD_REGEX.matches(cmdText)) {
      promise.reject(
        "BLE_READ_ONLY_ANALYZER_UART",
        "Only documented KEY|<commandId>|<MODE|UP|DOWN|OK> keypad commands are permitted on BLE RX."
      )
      return
    }

    synchronized(gattWriteLock) {
      if (pendingWrites.size >= 4) {
        promise.reject("BLE_WRITE_QUEUE_FULL", "BLE RX write queue is busy.")
        return
      }
      pendingWrites.addLast(PendingGattWrite(payloadBytes, promise))
    }
    drainGattWriteQueue()
  }

  @SuppressLint("MissingPermission")
  private fun drainGattWriteQueue() {
    val next: PendingGattWrite
    val gatt: BluetoothGatt?
    val rxChar: BluetoothGattCharacteristic?

    synchronized(gattWriteLock) {
      if (writeInFlight || pendingWrites.isEmpty()) return
      gatt = activeGatt
      rxChar = activeRxChar
      if (!isGattConnected || gatt == null || rxChar == null) {
        failAllPendingWrites("BLE_DISCONNECTED", "BLE GATT connection closed before queued write.")
        return
      }
      next = pendingWrites.removeFirst()
      writeInFlight = true
      activeWritePromise = next.promise
    }

    val writeType = when {
      (rxChar!!.properties and BluetoothGattCharacteristic.PROPERTY_WRITE) != 0 ->
        BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
      (rxChar.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE) != 0 ->
        BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
      else -> {
        synchronized(gattWriteLock) {
          activeWritePromise = null
          writeInFlight = false
        }
        next.promise.reject("GATT_CHAR_NOT_WRITABLE", "NUS RX characteristic does not support write.")
        drainGattWriteQueue()
        return
      }
    }

    val started = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        gatt!!.writeCharacteristic(rxChar, next.bytes, writeType) == BluetoothStatusCodes.SUCCESS
      } else {
        @Suppress("DEPRECATION")
        rxChar.writeType = writeType
        @Suppress("DEPRECATION")
        rxChar.value = next.bytes
        @Suppress("DEPRECATION")
        gatt!!.writeCharacteristic(rxChar)
      }
    } catch (e: SecurityException) {
      synchronized(gattWriteLock) {
        activeWritePromise = null
        writeInFlight = false
      }
      next.promise.reject("PERMISSION_DENIED", e.message ?: "Missing BLE write permission", e)
      drainGattWriteQueue()
      return
    } catch (e: Exception) {
      synchronized(gattWriteLock) {
        activeWritePromise = null
        writeInFlight = false
      }
      next.promise.reject("GATT_WRITE_ERROR", e.message ?: "BLE RX write threw an exception", e)
      drainGattWriteQueue()
      return
    }

    if (!started) {
      synchronized(gattWriteLock) {
        activeWritePromise = null
        writeInFlight = false
      }
      next.promise.reject("GATT_WRITE_REJECTED", "Android BluetoothGatt rejected RX write request.")
      drainGattWriteQueue()
    }
  }

  private fun failAllPendingWrites(code: String, message: String) {
    val toReject = mutableListOf<Promise>()
    synchronized(gattWriteLock) {
      activeWritePromise?.let { toReject.add(it) }
      activeWritePromise = null
      writeInFlight = false
      while (pendingWrites.isNotEmpty()) {
        toReject.add(pendingWrites.removeFirst().promise)
      }
    }
    for (p in toReject) {
      try {
        p.reject(code, message)
      } catch (_: Exception) {
      }
    }
  }

  @SuppressLint("MissingPermission")
  private fun disconnectBleInternal(
    rejectPendingConnect: Boolean = true,
    cancelReason: String = "BLE GATT disconnected."
  ) {
    cancelConnectTimeout()
    isGattConnected = false
    areNotificationsSubscribed = false
    activeBleAddress = null
    activeTxChar = null
    activeTxCharUuid = null
    activeRxChar = null
    val gatt = activeGatt
    activeGatt = null
    failAllPendingWrites("BLE_DISCONNECTED", "BLE GATT disconnected before write completed.")
    if (rejectPendingConnect) {
      settleConnectPromiseError("BLE_CONNECT_CANCELLED", cancelReason)
    }
    if (gatt == null) return
    try {
      if (hasBleConnectPermission()) {
        gatt.disconnect()
      }
    } catch (_: Exception) {
    }
    try {
      gatt.close()
    } catch (_: Exception) {
    }
  }

  @ReactMethod
  fun disconnectBleDevice(promise: Promise) {
    disconnectBleInternal(rejectPendingConnect = true, cancelReason = "Disconnected by caller.")
    promise.resolve(true)
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun printEscPosBluetooth(address: String, base64EscPosPayload: String, promise: Promise) {
    if (!hasBleConnectPermission()) {
      promise.reject("PERMISSION_DENIED", "BLUETOOTH_CONNECT permission is required for thermal printing.")
      return
    }
    val adapter = getBluetoothAdapter()
    if (adapter == null || !adapter.isEnabled) {
      promise.reject("BLUETOOTH_DISABLED", "Bluetooth is disabled.")
      return
    }

    val payloadBytes = try {
      Base64.decode(base64EscPosPayload, Base64.DEFAULT)
    } catch (e: IllegalArgumentException) {
      promise.reject("INVALID_PRINT_PAYLOAD", "Invalid base64 ESC/POS print payload.", e)
      return
    }

    Thread {
      var socket: BluetoothSocket? = null
      try {
        val device = adapter.getRemoteDevice(address.trim())
        socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
        activePrinterSocket = socket
        socket.connect()
        val out = socket.outputStream
        out.write(payloadBytes)
        out.flush()
        val res = Arguments.createMap().apply {
          putBoolean("printed", true)
          putInt("bytesWritten", payloadBytes.size)
          putBoolean("verifiedOnPhysicalHardware", true)
        }
        promise.resolve(res)
      } catch (e: SecurityException) {
        promise.reject("PERMISSION_DENIED", e.message ?: "Bluetooth permission denied", e)
      } catch (e: IOException) {
        promise.reject("PRINTER_CONNECT_FAILED", e.message ?: "Bluetooth thermal printer I/O failed", e)
      } catch (e: Exception) {
        promise.reject("PRINTER_ERROR", e.message ?: "Unexpected printer error", e)
      } finally {
        activePrinterSocket = null
        try {
          socket?.close()
        } catch (_: Exception) {
        }
      }
    }.start()
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter compatibility
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter compatibility
  }

  override fun onHostResume() {
    // Listener hook for foreground transitions
  }

  override fun onHostPause() {
    stopBleScanInternal(
      rejectCode = "BLE_SCAN_CANCELLED",
      rejectMessage = "BLE scan stopped because app moved to background."
    )
  }

  override fun onHostDestroy() {
    stopBleScanInternal(
      rejectCode = "BLE_SCAN_CANCELLED",
      rejectMessage = "BLE scan stopped because activity was destroyed."
    )
    disconnectBleInternal(
      rejectPendingConnect = true,
      cancelReason = "BLE connection closed because activity was destroyed."
    )
    try {
      activePrinterSocket?.close()
    } catch (_: Exception) {
    } finally {
      activePrinterSocket = null
    }
  }
}
