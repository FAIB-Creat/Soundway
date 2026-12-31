package com.sounway.app.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface LikedTrackDao {
    @Query("SELECT * FROM liked_tracks ORDER BY likedAtMs DESC")
    fun observeAll(): Flow<List<LikedTrackEntity>>

    @Query("SELECT * FROM liked_tracks ORDER BY likedAtMs DESC")
    suspend fun getAll(): List<LikedTrackEntity>

    @Query("SELECT EXISTS(SELECT 1 FROM liked_tracks WHERE canonicalKey = :key)")
    suspend fun exists(key: String): Boolean

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LikedTrackEntity)

    @Query("DELETE FROM liked_tracks WHERE canonicalKey = :key")
    suspend fun delete(key: String)
}

@Dao
interface PlaylistDao {
    @Query("SELECT * FROM playlists ORDER BY updatedAtMs DESC")
    fun observePlaylists(): Flow<List<PlaylistEntity>>

    @Query("SELECT * FROM playlists ORDER BY updatedAtMs DESC")
    suspend fun getPlaylists(): List<PlaylistEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPlaylist(playlist: PlaylistEntity)

    @Query("UPDATE playlists SET name = :name, updatedAtMs = :updatedAtMs WHERE id = :id")
    suspend fun renamePlaylist(id: String, name: String, updatedAtMs: Long)

    @Query("DELETE FROM playlists WHERE id = :id")
    suspend fun deletePlaylist(id: String)

    @Query("SELECT * FROM playlist_tracks WHERE playlistId = :playlistId ORDER BY position ASC, addedAtMs ASC")
    fun observeTracksForPlaylist(playlistId: String): Flow<List<PlaylistTrackEntity>>

    @Query("SELECT * FROM playlist_tracks ORDER BY position ASC, addedAtMs ASC")
    fun observeAllPlaylistTracks(): Flow<List<PlaylistTrackEntity>>

    @Query("SELECT * FROM playlist_tracks WHERE playlistId = :playlistId ORDER BY position ASC, addedAtMs ASC")
    suspend fun getTracksForPlaylist(playlistId: String): List<PlaylistTrackEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTrack(item: PlaylistTrackEntity)

    @Query("DELETE FROM playlist_tracks WHERE playlistId = :playlistId AND canonicalKey = :canonicalKey")
    suspend fun removeTrack(playlistId: String, canonicalKey: String)

    @Query("DELETE FROM playlist_tracks WHERE playlistId = :playlistId")
    suspend fun clearPlaylistTracks(playlistId: String)
}

@Dao
interface HistoryDao {
    @Query("SELECT * FROM play_history ORDER BY playedAtMs DESC LIMIT 60")
    fun observeRecent(): Flow<List<PlayHistoryEntity>>

    @Query("SELECT * FROM play_history WHERE canonicalKey = :key LIMIT 1")
    suspend fun getByKey(key: String): PlayHistoryEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entry: PlayHistoryEntity)

    @Query("DELETE FROM play_history WHERE canonicalKey NOT IN (SELECT canonicalKey FROM play_history ORDER BY playedAtMs DESC LIMIT 120)")
    suspend fun trimOld()
}

@Dao
interface PlayedKeyDao {
    @Query("SELECT * FROM played_keys ORDER BY playedAtMs DESC LIMIT 500")
    suspend fun getRecentKeys(): List<PlayedKeyEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: PlayedKeyEntity)

    @Query("DELETE FROM played_keys WHERE canonicalKey NOT IN (SELECT canonicalKey FROM played_keys ORDER BY playedAtMs DESC LIMIT 500)")
    suspend fun trimOld()
}

@Dao
interface LyricsCacheDao {
    @Query("SELECT * FROM lyrics_cache WHERE trackKey = :key LIMIT 1")
    suspend fun get(key: String): LyricsCacheEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LyricsCacheEntity)

    @Query("UPDATE lyrics_cache SET lastAccessedMs = :nowMs WHERE trackKey = :key")
    suspend fun touch(key: String, nowMs: Long)

    @Query("DELETE FROM lyrics_cache WHERE trackKey NOT IN (SELECT trackKey FROM lyrics_cache ORDER BY lastAccessedMs DESC LIMIT :maxEntries)")
    suspend fun trimToLimit(maxEntries: Int = 100)
}
