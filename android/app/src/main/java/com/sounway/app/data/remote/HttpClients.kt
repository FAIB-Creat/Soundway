package com.sounway.app.data.remote

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.net.URI
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

interface NetworkStateProvider {
    fun isOnline(): Boolean
    fun isCellularOrMetered(): Boolean
}

class AndroidNetworkStateProvider(
    private val context: Context,
) : NetworkStateProvider {
    private val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    override fun isOnline(): Boolean {
        val manager = cm ?: return true
        val active = manager.activeNetwork ?: return false
        val caps = manager.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override fun isCellularOrMetered(): Boolean {
        val manager = cm ?: return false
        val active = manager.activeNetwork ?: return false
        val caps = manager.getNetworkCapabilities(active) ?: return false
        return manager.isActiveNetworkMetered ||
            (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) &&
                !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))
    }
}

object HttpClients {
    val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()
    const val DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    fun createSharedClient(): OkHttpClient =
        OkHttpClient.Builder()
            .protocols(listOf(Protocol.HTTP_2, Protocol.HTTP_1_1))
            .connectionPool(ConnectionPool(16, 3, TimeUnit.MINUTES))
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .writeTimeout(8, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()

    fun headersForAudioHost(url: String): Map<String, String> {
        val host = runCatching { URI(url).host?.lowercase().orEmpty() }.getOrDefault("")
        return when {
            host.contains("googlevideo.com") -> mapOf(
                "User-Agent" to DESKTOP_UA,
                "Referer" to "https://www.youtube.com/",
            )
            host.contains("saavncdn.com") -> mapOf(
                "User-Agent" to DESKTOP_UA,
                "Referer" to "https://www.jiosaavn.com/",
            )
            host.contains("soundcloud") || host.contains("sndcdn.com") -> mapOf(
                "User-Agent" to DESKTOP_UA,
                "Referer" to "https://soundcloud.com/",
            )
            else -> mapOf("User-Agent" to DESKTOP_UA)
        }
    }
}

suspend fun OkHttpClient.executeCancellable(
    request: Request,
    timeoutMs: Long? = null,
): Response {
    val client = if (timeoutMs != null && timeoutMs > 0L) {
        newBuilder()
            .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
            .build()
    } else {
        this
    }
    return suspendCancellableCoroutine { cont ->
        val call = client.newCall(request)
        cont.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(e)
            }

            override fun onResponse(call: Call, response: Response) {
                if (!cont.isActive) {
                    response.close()
                    return
                }
                cont.resume(response)
            }
        })
    }
}

suspend fun OkHttpClient.getString(
    url: String,
    headers: Map<String, String> = emptyMap(),
    timeoutMs: Long = 5500L,
): String? {
    val reqBuilder = Request.Builder().url(url).get()
    headers.forEach { (k, v) -> reqBuilder.header(k, v) }
    if (!headers.containsKey("User-Agent")) {
        reqBuilder.header("User-Agent", HttpClients.DESKTOP_UA)
    }
    val response = executeCancellable(reqBuilder.build(), timeoutMs)
    return response.use { res ->
        if (!res.isSuccessful) null else res.body?.string()
    }
}

suspend fun OkHttpClient.postJson(
    url: String,
    bodyJson: String,
    headers: Map<String, String> = emptyMap(),
    timeoutMs: Long = 5500L,
): String? {
    val reqBuilder = Request.Builder()
        .url(url)
        .post(bodyJson.toRequestBody(HttpClients.JSON_MEDIA_TYPE))
    headers.forEach { (k, v) -> reqBuilder.header(k, v) }
    if (!headers.containsKey("User-Agent")) {
        reqBuilder.header("User-Agent", HttpClients.DESKTOP_UA)
    }
    val response = executeCancellable(reqBuilder.build(), timeoutMs)
    return response.use { res ->
        if (!res.isSuccessful) null else res.body?.string()
    }
}
