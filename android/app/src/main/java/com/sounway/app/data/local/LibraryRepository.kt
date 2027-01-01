package com.sounway.app.data.local

import com.sounway.app.core.Playlist
import com.sounway.app.core.PlaylistBackup
import com.sounway.app.core.PlaylistItem
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.util.UUID

class LibraryRepository(
    private val database: SoundwayDatabase,
    private val json: Json,
) {
    private val likedDao = database.likedTrackDao()
    private val playlistDao = database.playlistDao()
    private val historyDao = database.historyDao()
    private val playedKeyDao = database.playedKeyDao()

    val likedTracksFlow: Flow<List<Track>> = likedDao.observeAll().map { entities ->
        entities.mapNotNull { decodeTrack(it.trackJson) }
    }

    val likedKeysFlow: Flow<Set<String>> = likedDao.observeAll().map { entities ->
        entities.map { it.canonicalKey }.toSet()
    }

    val playlistsFlow: Flow<List<Playlist>> = combine(
        playlistDao.observePlaylists(),
        playlistDao.observeAllPlaylistTracks(),
    ) { playlists, tracks ->
        val grouped = tracks.groupBy { it.playlistId }
        playlists.map { pl ->
            val items = grouped[pl.id].orEmpty().mapNotNull { entry ->
                decodeTrack(entry.trackJson)?.let { track ->
                    PlaylistItem(track = track, addedAtMs = entry.addedAtMs)
                }
            }
            Playlist(
                id = pl.id,
                name = pl.name,
                items = items,
                createdAtMs = pl.createdAtMs,
                updatedAtMs = pl.updatedAtMs,
            )
        }
    }

    val recentHistoryFlow: Flow<List<Track>> = historyDao.observeRecent().map { entities ->
        entities.mapNotNull { decodeTrack(it.trackJson) }
    }

    suspend fun toggleLike(track: Track): Boolean {
        val key = track.canonicalKey
        return if (likedDao.exists(key)) {
            likedDao.delete(key)
            false
        } else {
            likedDao.upsert(
                LikedTrackEntity(
                    canonicalKey = key,
                    trackJson = json.encodeToString(track),
                    likedAtMs = System.currentTimeMillis(),
                ),
            )
            true
        }
    }

    suspend fun createPlaylist(name: String): Playlist {
        val clean = name.trim().take(80).ifEmpty { "Playlist Baru" }
        val now = System.currentTimeMillis()
        val id = "pl_${UUID.randomUUID().toString().take(12)}"
        val entity = PlaylistEntity(
            id = id,
            name = clean,
            createdAtMs = now,
            updatedAtMs = now,
        )
        playlistDao.upsertPlaylist(entity)
        return Playlist(id = id, name = clean, items = emptyList(), createdAtMs = now, updatedAtMs = now)
    }

    suspend fun renamePlaylist(playlistId: String, newName: String) {
        val clean = newName.trim().take(80)
        if (clean.isEmpty()) return
        playlistDao.renamePlaylist(playlistId, clean, System.currentTimeMillis())
    }

    suspend fun deletePlaylist(playlistId: String) {
        playlistDao.clearPlaylistTracks(playlistId)
        playlistDao.deletePlaylist(playlistId)
    }

    suspend fun addTrackToPlaylist(playlistId: String, track: Track) {
        val existing = playlistDao.getTracksForPlaylist(playlistId)
        val key = track.canonicalKey
        if (existing.any { it.canonicalKey == key }) return
        playlistDao.upsertTrack(
            PlaylistTrackEntity(
                playlistId = playlistId,
                canonicalKey = key,
                trackJson = json.encodeToString(track),
                addedAtMs = System.currentTimeMillis(),
                position = existing.size,
            ),
        )
        val pl = playlistDao.getPlaylists().firstOrNull { it.id == playlistId } ?: return
        playlistDao.upsertPlaylist(pl.copy(updatedAtMs = System.currentTimeMillis()))
    }

    suspend fun removeTrackFromPlaylist(playlistId: String, track: Track) {
        playlistDao.removeTrack(playlistId, track.canonicalKey)
        val pl = playlistDao.getPlaylists().firstOrNull { it.id == playlistId } ?: return
        playlistDao.upsertPlaylist(pl.copy(updatedAtMs = System.currentTimeMillis()))
    }

    suspend fun reorderPlaylistTrack(playlistId: String, fromIndex: Int, toIndex: Int) {
        val current = playlistDao.getTracksForPlaylist(playlistId).toMutableList()
        if (fromIndex !in current.indices || toIndex !in current.indices || fromIndex == toIndex) return
        val moved = current.removeAt(fromIndex)
        current.add(toIndex, moved)
        current.forEachIndexed { idx, entity ->
            playlistDao.upsertTrack(entity.copy(position = idx))
        }
        val pl = playlistDao.getPlaylists().firstOrNull { it.id == playlistId } ?: return
        playlistDao.upsertPlaylist(pl.copy(updatedAtMs = System.currentTimeMillis()))
    }

    suspend fun recordPlayed(track: Track) {
        val now = System.currentTimeMillis()
        val key = track.canonicalKey
        val existing = historyDao.getByKey(key)
        historyDao.upsert(
            PlayHistoryEntity(
                canonicalKey = key,
                trackJson = json.encodeToString(track),
                playedAtMs = now,
                playCount = (existing?.playCount ?: 0) + 1,
            ),
        )
        historyDao.trimOld()
        playedKeyDao.upsert(
            PlayedKeyEntity(
                canonicalKey = key,
                artistKey = TextNormalizer.normalizeKey(
                    TextNormalizer.splitArtists(track.artist, track.title).first.ifBlank { track.artist },
                ),
                playedAtMs = now,
            ),
        )
        playedKeyDao.trimOld()
    }

    suspend fun loadPlayedKeys(): Set<String> =
        playedKeyDao.getRecentKeys().map { it.canonicalKey }.toSet()

    suspend fun exportBackupJson(): String {
        val liked = likedDao.getAll().mapNotNull { decodeTrack(it.trackJson) }
        val playlists = playlistDao.getPlaylists().map { pl ->
            val items = playlistDao.getTracksForPlaylist(pl.id).mapNotNull { entry ->
                decodeTrack(entry.trackJson)?.let { PlaylistItem(it, entry.addedAtMs) }
            }
            Playlist(
                id = pl.id,
                name = pl.name,
                items = items,
                createdAtMs = pl.createdAtMs,
                updatedAtMs = pl.updatedAtMs,
            )
        }
        return json.encodeToString(
            PlaylistBackup(
                version = 1,
                exportedAtMs = System.currentTimeMillis(),
                likedTracks = liked,
                playlists = playlists,
            ),
        )
    }

    suspend fun importBackupJson(rawJson: String): Result<Int> = runCatching {
        val backup = json.decodeFromString<PlaylistBackup>(rawJson)
        var importedCount = 0
        backup.likedTracks.forEach { track ->
            likedDao.upsert(
                LikedTrackEntity(
                    canonicalKey = track.canonicalKey,
                    trackJson = json.encodeToString(track),
                    likedAtMs = System.currentTimeMillis(),
                ),
            )
            importedCount++
        }
        backup.playlists.forEach { playlist ->
            val now = System.currentTimeMillis()
            playlistDao.upsertPlaylist(
                PlaylistEntity(
                    id = playlist.id.ifBlank { "pl_${UUID.randomUUID().toString().take(12)}" },
                    name = playlist.name.trim().take(80).ifEmpty { "Playlist Impor" },
                    createdAtMs = playlist.createdAtMs,
                    updatedAtMs = now,
                ),
            )
            playlist.items.forEachIndexed { idx, item ->
                playlistDao.upsertTrack(
                    PlaylistTrackEntity(
                        playlistId = playlist.id,
                        canonicalKey = item.track.canonicalKey,
                        trackJson = json.encodeToString(item.track),
                        addedAtMs = item.addedAtMs,
                        position = idx,
                    ),
                )
            }
            importedCount++
        }
        importedCount
    }

    private fun decodeTrack(raw: String): Track? =
        runCatching { json.decodeFromString<Track>(raw) }.getOrNull()
}
