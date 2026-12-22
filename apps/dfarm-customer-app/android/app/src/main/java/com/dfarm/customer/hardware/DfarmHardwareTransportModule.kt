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
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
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

  private val mainHandler = Handler(Looper.getMainLooper())
  private var activeGatt: BluetoothGatt? = null
  private var activeScanCallback: ScanCallback? = null
  private var activePrinterSocket: BluetoothSocket? = null
  private var activeBleAddress: String? = null
  private var isScanning = false

  companion object {
    const val NAME = "DfarmHardwareTransport"
    private const val ACTION_USB_PERMISSION = "com.dfarm.customer.USB_PERMISSION"
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private val CCCD_UUID: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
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

  private fun hasBleScanPermission(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      hasPermission(Manifest.permission.BLUETOOTH_SCAN)
    } else {
      hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
        hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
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
        putBoolean("verifiedOnPhysicalHardware", false)
        putString("activeBleAddress", activeBleAddress)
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

    stopBleScanInternal()
    val found = linkedMapOf<String, WritableMap>()
    val boundedTimeout = timeoutMs.coerceIn(1000, 15000).toLong()

    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        val dev = result.device ?: return
        val addr = dev.address ?: return
        val serviceUuids = Arguments.createArray()
        result.scanRecord?.serviceUuids?.forEach { parcelUuid ->
          serviceUuids.pushString(parcelUuid.uuid.toString().lowercase())
        }
        val resolvedName = if (hasBleConnectPermission()) {
          dev.name ?: result.scanRecord?.deviceName ?: "Unnamed BLE"
        } else {
          result.scanRecord?.deviceName ?: "Unnamed BLE"
        }
        val entry = Arguments.createMap().apply {
          putString("address", addr)
          putString("name", resolvedName)
          putInt("rssi", result.rssi)
          putArray("serviceUuids", serviceUuids)
        }
        found[addr] = entry
      }

      override fun onScanFailed(errorCode: Int) {
        stopBleScanInternal()
        promise.reject("BLE_SCAN_FAILED", "Android BLE scan failed with errorCode=$errorCode")
      }
    }

    try {
      activeScanCallback = callback
      isScanning = true
      scanner.startScan(callback)
      mainHandler.postDelayed({
        if (isScanning) {
          stopBleScanInternal()
          val arr = Arguments.createArray()
          found.values.forEach { arr.pushMap(it) }
          promise.resolve(arr)
        }
      }, boundedTimeout)
    } catch (e: SecurityException) {
      stopBleScanInternal()
      promise.reject("PERMISSION_DENIED", e.message ?: "BLE scan security exception", e)
    } catch (e: Exception) {
      stopBleScanInternal()
      promise.reject("BLE_SCAN_ERROR", e.message ?: "BLE scan error", e)
    }
  }

  @SuppressLint("MissingPermission")
  private fun stopBleScanInternal() {
    val cb = activeScanCallback ?: return
    val adapter = getBluetoothAdapter()
    try {
      if (isScanning && hasBleScanPermission()) {
        adapter?.bluetoothLeScanner?.stopScan(cb)
      }
    } catch (_: Exception) {
    } finally {
      isScanning = false
      activeScanCallback = null
    }
  }

  @SuppressLint("MissingPermission")
  @ReactMethod
  fun connectBleGattDevice(address: String, serviceUuidStr: String, txCharUuidStr: String, promise: Promise) {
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

    disconnectBleInternal()
    val serviceUuid = UUID.fromString(serviceUuidStr)
    val txCharUuid = UUID.fromString(txCharUuidStr)
    var settled = false

    val gattCallback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS) {
          disconnectBleInternal()
          val evt = Arguments.createMap().apply {
            putString("state", "ERROR")
            putString("address", cleanAddress)
            putInt("status", status)
          }
          emitEvent("dfarmHardwareState", evt)
          if (!settled) {
            settled = true
            promise.reject("BLE_CONNECT_FAILED", "GATT connection failed with status=$status")
          }
          return
        }

        if (newState == BluetoothProfile.STATE_CONNECTED) {
          activeBleAddress = cleanAddress
          val evt = Arguments.createMap().apply {
            putString("state", "CONNECTED")
            putString("address", cleanAddress)
          }
          emitEvent("dfarmHardwareState", evt)
          gatt.discoverServices()
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
          disconnectBleInternal()
          val evt = Arguments.createMap().apply {
            putString("state", "DISCONNECTED")
            putString("address", cleanAddress)
          }
          emitEvent("dfarmHardwareState", evt)
        }
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        if (status != BluetoothGatt.GATT_SUCCESS) {
          if (!settled) {
            settled = true
            promise.reject("GATT_DISCOVERY_FAILED", "Service discovery failed with status=$status")
          }
          return
        }
        val service = gatt.getService(serviceUuid)
        val txChar = service?.getCharacteristic(txCharUuid)
        if (txChar == null) {
          if (!settled) {
            settled = true
            promise.reject("GATT_CHARACTERISTIC_MISSING", "Nordic UART TX characteristic not found on device.")
          }
          return
        }
        gatt.setCharacteristicNotification(txChar, true)
        val descriptor = txChar.getDescriptor(CCCD_UUID)
        if (descriptor != null) {
          val started = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gatt.writeDescriptor(descriptor, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == 0
          } else {
            @Suppress("DEPRECATION")
            descriptor.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            @Suppress("DEPRECATION")
            gatt.writeDescriptor(descriptor)
          }
          if (!started && !settled) {
            settled = true
            disconnectBleInternal()
            promise.reject("GATT_CCCD_WRITE_FAILED", "Failed to enable BLE TX notifications on device.")
          }
          return
        }
        try {
          gatt.requestMtu(247)
        } catch (_: Exception) {
        }
        if (!settled) {
          settled = true
          val res = Arguments.createMap().apply {
            putBoolean("connected", true)
            putString("address", cleanAddress)
          }
          promise.resolve(res)
        }
      }

      override fun onDescriptorWrite(
        gatt: BluetoothGatt,
        descriptor: BluetoothGattDescriptor,
        status: Int
      ) {
        if (descriptor.uuid != CCCD_UUID) return
        if (status != BluetoothGatt.GATT_SUCCESS) {
          if (!settled) {
            settled = true
            disconnectBleInternal()
            promise.reject("GATT_CCCD_WRITE_FAILED", "CCCD notification enable failed with status=$status")
          }
          return
        }
        try {
          gatt.requestMtu(247)
        } catch (_: Exception) {
        }
        if (!settled) {
          settled = true
          val res = Arguments.createMap().apply {
            putBoolean("connected", true)
            putString("address", cleanAddress)
          }
          promise.resolve(res)
        }
      }

      override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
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
        val evt = Arguments.createMap().apply {
          putString("address", cleanAddress)
          putString("base64Payload", Base64.encodeToString(value, Base64.NO_WRAP))
        }
        emitEvent("dfarmBleDataFrame", evt)
      }

      @Deprecated("Deprecated in API 33")
      override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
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
      activeGatt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        device.connectGatt(reactCtx, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
      } else {
        device.connectGatt(reactCtx, false, gattCallback)
      }
    } catch (e: SecurityException) {
      promise.reject("PERMISSION_DENIED", e.message ?: "Missing BLE permission", e)
    } catch (e: Exception) {
      promise.reject("BLE_CONNECT_ERROR", e.message ?: "Failed connecting GATT", e)
    }
  }

  @SuppressLint("MissingPermission")
  private fun disconnectBleInternal() {
    activeBleAddress = null
    val gatt = activeGatt ?: return
    activeGatt = null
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
    disconnectBleInternal()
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
    stopBleScanInternal()
  }

  override fun onHostDestroy() {
    stopBleScanInternal()
    disconnectBleInternal()
    try {
      activePrinterSocket?.close()
    } catch (_: Exception) {
    } finally {
      activePrinterSocket = null
    }
  }
}
