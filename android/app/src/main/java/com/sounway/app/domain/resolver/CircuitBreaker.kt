package com.sounway.app.domain.resolver

import kotlinx.coroutines.CancellationException
import java.util.concurrent.ConcurrentHashMap

class CircuitBreaker(
    private val failureThreshold: Int = DEFAULT_FAILURE_THRESHOLD,
    private val cooldownMs: Long = DEFAULT_COOLDOWN_MS,
    private val clockMs: () -> Long = { System.currentTimeMillis() },
    private val onEwmaUpdated: ((Map<String, Long>) -> Unit)? = null,
) {
    private data class BreakerState(
        var consecutiveFailures: Int = 0,
        var openUntilMs: Long = 0L,
        var ewmaMs: Long = 1200L,
        var samples: Int = 0,
    )

    private val states = ConcurrentHashMap<String, BreakerState>()

    fun seedEwma(initial: Map<String, Long>) {
        initial.forEach { (key, value) ->
            if (value > 0L) {
                states.computeIfAbsent(key) { BreakerState() }.ewmaMs = value
            }
        }
    }

    fun isAvailable(key: String): Boolean {
        val state = states[key] ?: return true
        val now = clockMs()
        return if (state.openUntilMs <= now) {
            if (state.openUntilMs > 0L) {
                state.openUntilMs = 0L
                state.consecutiveFailures = 0
            }
            true
        } else {
            false
        }
    }

    fun ensureAtLeastOneAvailable(keys: List<String>): List<String> {
        val available = keys.filter { isAvailable(it) }
        if (available.isNotEmpty()) return rankByLatency(available)
        keys.forEach { key ->
            states[key]?.let {
                it.openUntilMs = 0L
                it.consecutiveFailures = 0
            }
        }
        return rankByLatency(keys)
    }

    fun rankByLatency(keys: List<String>): List<String> =
        keys.sortedBy { states[it]?.ewmaMs ?: 1200L }

    fun ewmaFor(key: String): Long = states[key]?.ewmaMs ?: 1200L

    fun snapshotEwma(): Map<String, Long> =
        states.mapValues { (_, state) -> state.ewmaMs }

    fun recordSuccess(key: String, latencyMs: Long) {
        val state = states.computeIfAbsent(key) { BreakerState() }
        synchronized(state) {
            state.consecutiveFailures = 0
            state.openUntilMs = 0L
            val clamped = latencyMs.coerceIn(50L, 15_000L)
            state.ewmaMs = if (state.samples == 0) {
                clamped
            } else {
                (state.ewmaMs * 0.65 + clamped * 0.35).toLong()
            }
            state.samples++
        }
        onEwmaUpdated?.invoke(snapshotEwma())
    }

    fun recordFailure(key: String, error: Throwable? = null) {
        if (error is CancellationException) return
        val state = states.computeIfAbsent(key) { BreakerState() }
        synchronized(state) {
            state.consecutiveFailures++
            if (state.consecutiveFailures >= failureThreshold) {
                state.openUntilMs = clockMs() + cooldownMs
                state.consecutiveFailures = 0
            }
            state.ewmaMs = (state.ewmaMs * 1.15).toLong().coerceAtMost(12_000L)
        }
    }

    fun resetAll() {
        states.clear()
    }

    companion object {
        const val DEFAULT_FAILURE_THRESHOLD = 3
        const val DEFAULT_COOLDOWN_MS = 60_000L
    }
}
