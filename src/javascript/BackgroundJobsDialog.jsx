import React, {useMemo, useState, useEffect, useRef} from 'react';
import PropTypes from 'prop-types';
import {useQuery} from '@apollo/client';
import {
    Button,
    Loader,
    Modal,
    ModalBody,
    ModalFooter,
    ModalHeader,
    Switch,
    TablePagination,
    Typography
} from '@jahia/moonstone';
import {BackgroundJobsQuery} from './backgroundJobs.gql-queries';

const AUTO_REFRESH_DELAY_MS = 5000;
const DEFAULT_ROWS_PER_PAGE = 50;
const STATUS_ORDER = ['EXECUTING', 'SCHEDULED', 'ADDED', 'FAILED', 'CANCELED', 'SUCCESSFUL', 'UNKNOWN'];
const SESSION_STORAGE_KEY = 'pagebuilderBackgroundJobsDialogState';
// Darkened from the original #0f7ea8 (~4.6:1 on white, failing both the WCAG AA 4.5:1
// minimum in practice and the AAA 7:1 target) to a same-hue #0a5c7a (~7.4:1 on white),
// so the status fold/unfold control's 11px label meets the AAA contrast target while
// remaining visually recognisable as the same teal-blue link colour.
const STATUS_TOGGLE_COLOR = '#0a5c7a';
const DIALOG_TITLE_ID = 'background-jobs-dialog-title';
// Same footprint as the former Material-UI dialog (fullWidth, maxWidth="xl").
const DIALOG_STYLE = {width: 'calc(100% - 96px)', maxWidth: '1920px'};
const SWITCH_LABEL_STYLE = {display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer'};
const SWITCH_TEXT_STYLE = {color: '#1f2a33', fontWeight: 500, fontSize: '13px'};
// Moonstone's Table lays its rows out with flexbox for data tables, which ignores the
// colSpan status rows and the fixed column widths of this one: it stays a native <table>,
// with the cell border and alignment it had with Material-UI.
const TABLE_STYLE = {tableLayout: 'fixed', minWidth: '980px', width: '100%', borderCollapse: 'collapse', borderSpacing: 0};
const HEADER_ROW_STYLE = {height: 56};
const CELL_BASE_STYLE = {textAlign: 'left', verticalAlign: 'middle', borderBottom: '1px solid rgba(224, 224, 224, 1)'};
const COMPACT_HEADER_CELL_STYLE = {
    ...CELL_BASE_STYLE,
    // #1f2a33 on white is ~14.6:1, already comfortably above the AAA 7:1 target.
    color: '#1f2a33',
    fontWeight: 600,
    fontSize: '11px',
    padding: '0 6px',
    lineHeight: '16px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
};
const COMPACT_CELL_STYLE = {
    ...CELL_BASE_STYLE,
    // #25313b on white is ~13.3:1, already comfortably above the AAA 7:1 target.
    color: '#25313b',
    fontSize: '11px',
    padding: '0 6px',
    lineHeight: '16px',
    height: '18px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
};
const WRAP_CELL_STYLE = {
    ...COMPACT_CELL_STYLE,
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
    lineHeight: '14px',
    paddingTop: '2px',
    paddingBottom: '2px',
    height: 'auto'
};

const readSessionState = () => {
    if (typeof window === 'undefined') {
        return null;
    }

    try {
        const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) {
            return null;
        }

        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
};

const writeSessionState = state => {
    if (typeof window === 'undefined') {
        return;
    }

    try {
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
        // Ignore session storage failures.
    }
};

const normalizeTimestamp = value => {
    if (!value || value <= 0) {
        return null;
    }

    // Some runtimes expose seconds, others milliseconds.
    return value < 100000000000 ? value * 1000 : value;
};

const getStatus = job => (job?.jobStatus || 'UNKNOWN').toUpperCase();

const compareStatus = (a, b) => {
    const ia = STATUS_ORDER.indexOf(a);
    const ib = STATUS_ORDER.indexOf(b);
    const wa = ia === -1 ? STATUS_ORDER.length : ia;
    const wb = ib === -1 ? STATUS_ORDER.length : ib;
    return wa - wb || a.localeCompare(b);
};

const getCreationTimestamp = job => {
    const directTimestamp = normalizeTimestamp(job?.createdTimestamp);
    if (directTimestamp) {
        return directTimestamp;
    }

    if (!job?.createdRaw) {
        return null;
    }

    const asString = String(job.createdRaw).trim();
    if (!asString) {
        return null;
    }

    if (/^\d+$/.test(asString)) {
        const parsedNumber = Number(asString);
        const normalized = normalizeTimestamp(parsedNumber);
        if (normalized) {
            return normalized;
        }
    }

    const dottedMatch = asString.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (dottedMatch) {
        const day = Number(dottedMatch[1]);
        const month = Number(dottedMatch[2]) - 1;
        const year = Number(dottedMatch[3]);
        const hour = Number(dottedMatch[4] || 0);
        const minute = Number(dottedMatch[5] || 0);
        const second = Number(dottedMatch[6] || 0);
        const ts = new Date(year, month, day, hour, minute, second).getTime();
        if (!Number.isNaN(ts) && ts > 0) {
            return ts;
        }
    }

    const nativeParsed = Date.parse(asString);
    if (!Number.isNaN(nativeParsed) && nativeParsed > 0) {
        return nativeParsed;
    }

    return null;
};

const getCreationTextFallback = job => job?.createdRaw || null;

const formatCreationDate = job => {
    const timestamp = getCreationTimestamp(job);
    if (timestamp) {
        try {
            // Passing `undefined` as the locale makes toLocaleString fall back to the
            // browser/user's own locale instead of hardcoding French formatting for
            // every Jahia user. `hour12: false` is kept because it is a formatting
            // option, not a locale override: it only forces a 24-hour clock and does
            // not change the date part's language, order or separators, so it stays
            // consistent with the user's own locale conventions.
            return new Date(timestamp).toLocaleString(undefined, {hour12: false});
        } catch (_) {
            return '-';
        }
    }

    return getCreationTextFallback(job) || '-';
};

const formatDuration = duration => {
    if (duration === null || duration === undefined || duration < 0) {
        return '-';
    }

    if (duration < 1000) {
        return `${duration} ms`;
    }

    return `${(duration / 1000).toFixed(2)} sec`;
};

const formatUser = userKey => {
    if (!userKey || String(userKey).trim() === '') {
        return 'system';
    }

    const normalized = String(userKey).trim();
    const shortName = normalized.substring(normalized.lastIndexOf('/') + 1).trim();
    return shortName || normalized;
};

const toJobKey = (job, index) => [
    job?.name || 'job',
    job?.group || 'group',
    job?.jobStatus || 'status',
    getCreationTimestamp(job) || 0,
    index
].join('|');

const LabelledSwitch = ({label, isChecked, onChange, style}) => (
    <label style={{...SWITCH_LABEL_STYLE, ...style}}>
        <Switch checked={isChecked} onChange={(event, value, checked) => onChange(checked)}/>
        <span style={SWITCH_TEXT_STYLE}>{label}</span>
    </label>
);

LabelledSwitch.propTypes = {
    label: PropTypes.string.isRequired,
    isChecked: PropTypes.bool.isRequired,
    onChange: PropTypes.func.isRequired,
    style: PropTypes.object
};

export const BackgroundJobsDialog = ({isOpen, onClose, onExited, siteKey, path, isInitialShowAll = false}) => {
    // Moonstone's Modal has no exit transition: call onExited as soon as the dialog closes,
    // where Material-UI called it at the end of its exit animation.
    const wasOpenRef = useRef(isOpen);
    useEffect(() => {
        if (wasOpenRef.current && !isOpen) {
            onExited();
        }

        wasOpenRef.current = isOpen;
    }, [isOpen, onExited]);

    const [autoRefresh, setAutoRefresh] = useState(() => {
        const state = readSessionState();
        return typeof state?.autoRefresh === 'boolean' ? state.autoRefresh : false;
    });
    const [groupFilters, setGroupFilters] = useState(() => {
        const state = readSessionState();
        return state?.groupFilters && typeof state.groupFilters === 'object' ? state.groupFilters : {};
    });
    const [statusExpanded, setStatusExpanded] = useState(() => {
        const state = readSessionState();
        return state?.statusExpanded && typeof state.statusExpanded === 'object' ? state.statusExpanded : {};
    });
    const [page, setPage] = useState(0);
    const [rowsPerPage, setRowsPerPage] = useState(() => {
        const state = readSessionState();
        return Number.isInteger(state?.rowsPerPage) ? state.rowsPerPage : DEFAULT_ROWS_PER_PAGE;
    });

    const {data, loading, error, refetch, networkStatus} = useQuery(BackgroundJobsQuery, {
        fetchPolicy: 'network-only',
        notifyOnNetworkStatusChange: true,
        skip: !isOpen,
        variables: {siteKey, path}
    });

    const showAllJobs = typeof data?.showAllJobs === 'boolean' ? data.showAllJobs : isInitialShowAll;
    const dialogTitle = showAllJobs ? 'BACKGROUND JOBS' : 'PUBLICATION JOBS';
    const emptyMessage = showAllJobs ? 'No background jobs found.' : 'No publication jobs found.';

    useEffect(() => {
        if (!isOpen || !autoRefresh) {
            return undefined;
        }

        const interval = window.setInterval(() => {
            // UseQuery already surfaces failures through the `error` state (thanks to
            // notifyOnNetworkStatusChange), so we only need to prevent this fire-and-forget
            // call from producing an unhandled promise rejection.
            refetch().catch(() => {});
        }, AUTO_REFRESH_DELAY_MS);

        return () => window.clearInterval(interval);
    }, [isOpen, autoRefresh, refetch]);

    const jobs = useMemo(() => {
        const nodes = data?.jobs || [];
        const mapped = nodes.map((job, index) => ({
            ...job,
            __status: getStatus(job),
            __creationTs: getCreationTimestamp(job),
            __key: toJobKey(job, index)
        }));

        return mapped.sort((a, b) => {
            const statusOrder = compareStatus(a.__status, b.__status);
            if (statusOrder !== 0) {
                return statusOrder;
            }

            const tsA = a.__creationTs || 0;
            const tsB = b.__creationTs || 0;
            if (tsA !== tsB) {
                return tsB - tsA;
            }

            const descA = (a?.jobDescription || a?.name || '').toLowerCase();
            const descB = (b?.jobDescription || b?.name || '').toLowerCase();
            return descA.localeCompare(descB);
        });
    }, [data]);

    const groups = useMemo(() => {
        const values = new Set();
        jobs.forEach(job => values.add(job?.group || 'Other'));
        return [...values].sort((a, b) => a.localeCompare(b));
    }, [jobs]);

    useEffect(() => {
        if (groups.length === 0) {
            return;
        }

        setGroupFilters(current => {
            const next = {...current};
            groups.forEach(group => {
                if (next[group] === undefined) {
                    next[group] = false;
                }
            });
            return next;
        });
    }, [groups]);

    const filteredJobs = useMemo(() => {
        if (!showAllJobs) {
            return jobs;
        }

        return jobs.filter(job => {
            const group = job?.group || 'Other';
            return groupFilters[group] !== false;
        });
    }, [jobs, groupFilters, showAllJobs]);

    const statusCounts = useMemo(() => {
        const counts = {};
        filteredJobs.forEach(job => {
            counts[job.__status] = (counts[job.__status] || 0) + 1;
        });
        return counts;
    }, [filteredJobs]);

    const statusKeys = useMemo(() => Object.keys(statusCounts).sort(compareStatus), [statusCounts]);

    useEffect(() => {
        if (statusKeys.length === 0) {
            return;
        }

        setStatusExpanded(current => {
            const next = {...current};
            statusKeys.forEach(status => {
                if (next[status] === undefined) {
                    next[status] = true;
                }
            });
            return next;
        });
    }, [statusKeys]);

    const jobsByStatus = useMemo(() => {
        const grouped = {};
        statusKeys.forEach(status => {
            grouped[status] = [];
        });
        filteredJobs.forEach(job => {
            grouped[job.__status].push(job);
        });
        return grouped;
    }, [filteredJobs, statusKeys]);

    const expandedVisibleJobs = useMemo(() => (
        statusKeys.flatMap(status => (statusExpanded[status] === false ? [] : jobsByStatus[status] || []))
    ), [statusKeys, statusExpanded, jobsByStatus]);

    useEffect(() => {
        const maxPage = Math.max(0, Math.ceil(expandedVisibleJobs.length / rowsPerPage) - 1);
        if (page > maxPage) {
            setPage(maxPage);
        }
    }, [expandedVisibleJobs.length, rowsPerPage, page]);

    const pagedVisibleJobKeys = useMemo(() => {
        const start = page * rowsPerPage;
        const rows = expandedVisibleJobs.slice(start, start + rowsPerPage);
        return new Set(rows.map(job => job.__key));
    }, [expandedVisibleJobs, page, rowsPerPage]);

    const handleToggleGroup = group => {
        setGroupFilters(current => ({...current, [group]: !current[group]}));
        setPage(0);
    };

    const handleToggleStatus = status => {
        setStatusExpanded(current => ({...current, [status]: !current[status]}));
        setPage(0);
    };

    useEffect(() => {
        writeSessionState({
            autoRefresh,
            groupFilters,
            statusExpanded,
            rowsPerPage
        });
    }, [autoRefresh, groupFilters, statusExpanded, rowsPerPage]);

    return (
        <Modal
            size="full"
            isOpen={isOpen}
            style={DIALOG_STYLE}
            aria-labelledby={DIALOG_TITLE_ID}
            onOpenChange={open => {
                if (!open) {
                    onClose();
                }
            }}
        >
            <>
                <ModalHeader id={DIALOG_TITLE_ID} title={dialogTitle}/>
                <ModalBody>
                    <div style={{display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '16px'}}>
                        <LabelledSwitch
                            label="Auto refresh"
                            isChecked={autoRefresh}
                            onChange={setAutoRefresh}
                        />
                        <Button
                            label={networkStatus === 4 ? 'Refreshing...' : 'Refresh'}
                            variant="outlined"
                            size="default"
                            disabled={networkStatus === 4}
                            onClick={() => {
                                // Same rationale as the auto-refresh interval above: errors are
                                // already reflected in the `error` state, so we just avoid an
                                // unhandled promise rejection here.
                                refetch().catch(() => {});
                            }}
                        />
                    </div>

                    {loading && !data && (
                        <div style={{display: 'flex', justifyContent: 'center', padding: '24px'}}>
                            <Loader size="big"/>
                        </div>
                    )}

                    {error && (
                        <Typography style={{color: 'var(--moon-color-danger)', marginBottom: '12px'}}>
                            Unable to load jobs: {error.message}
                        </Typography>
                    )}

                    {!loading && !error && jobs.length === 0 && (
                        <Typography style={{padding: '8px 0'}}>{emptyMessage}</Typography>
                    )}

                    {jobs.length > 0 && (
                        <div style={{display: 'flex', gap: '24px', marginTop: '8px'}}>
                            {showAllJobs && (
                                <div style={{minWidth: '220px', display: 'flex', flexDirection: 'column', alignItems: 'flex-start'}}>
                                    {groups.map(group => (
                                        <LabelledSwitch
                                            key={group}
                                            label={group}
                                            style={{padding: '4px 0'}}
                                            isChecked={groupFilters[group] !== false}
                                            onChange={() => handleToggleGroup(group)}
                                        />
                                    ))}
                                </div>
                            )}

                            <div style={{flex: 1, overflowX: 'auto'}}>
                                <table style={TABLE_STYLE}>
                                    <thead>
                                        <tr style={HEADER_ROW_STYLE}>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '16%'}}>Creation time</th>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '11%'}}>Type</th>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '21%'}}>Job name</th>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '15%'}}>User</th>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '29%'}}>Description</th>
                                            <th style={{...COMPACT_HEADER_CELL_STYLE, width: '8%'}}>Duration</th>
                                        </tr>
                                    </thead>
                                    {statusKeys.map(status => {
                                        const isExpanded = statusExpanded[status] !== false;
                                        const statusGroupId = `background-jobs-status-group-${status}`;
                                        return (
                                            // One <tbody> per status group instead of a
                                            // React.Fragment: this gives the disclosure button a single, stable
                                            // element id to point `aria-controls` at (an id is only valid once
                                            // per document, so it cannot be repeated on every job row), and the
                                            // element still exists - holding at least the toggle's own row - even
                                            // while collapsed. Multiple <tbody> elements inside one <table> are
                                            // valid HTML and render identically to the previous single-tbody markup.
                                            <tbody key={status} id={statusGroupId}>
                                                <tr style={{height: 18}}>
                                                    <td colSpan={6} style={{...CELL_BASE_STYLE, padding: '0 4px', height: '18px'}}>
                                                        <button
                                                            type="button"
                                                            aria-expanded={isExpanded}
                                                            aria-controls={statusGroupId}
                                                            style={{
                                                                    background: 'none',
                                                                    border: 0,
                                                                    color: STATUS_TOGGLE_COLOR,
                                                                    cursor: 'pointer',
                                                                    fontSize: '10px',
                                                                    fontWeight: 600,
                                                                    padding: 0
                                                                }}
                                                            onClick={() => handleToggleStatus(status)}
                                                        >
                                                            {isExpanded ? '▼ ' : '▶ '}
                                                            {`STATUS:${status} (${statusCounts[status]} ITEMS)`}
                                                        </button>
                                                    </td>
                                                </tr>

                                                {isExpanded &&
                                                    (jobsByStatus[status] || [])
                                                        .filter(job => pagedVisibleJobKeys.has(job.__key))
                                                        .map(job => (
                                                            <tr key={job.__key} style={{height: 'auto'}}>
                                                                <td style={COMPACT_CELL_STYLE}>{formatCreationDate(job)}</td>
                                                                <td style={COMPACT_CELL_STYLE}>{job?.group || '-'}</td>
                                                                <td
                                                                    title={job?.name || '-'}
                                                                    style={{
                                                                        ...COMPACT_CELL_STYLE,
                                                                        overflow: 'hidden',
                                                                        textOverflow: 'ellipsis'
                                                                    }}
                                                                >
                                                                    {job?.name || '-'}
                                                                </td>
                                                                <td style={WRAP_CELL_STYLE}>{formatUser(job?.userKey)}</td>
                                                                <td
                                                                    title={job?.jobDescription || job?.name || '-'}
                                                                    style={WRAP_CELL_STYLE}
                                                                >
                                                                    {job?.jobDescription || job?.name || '-'}
                                                                </td>
                                                                <td style={COMPACT_CELL_STYLE}>{formatDuration(job?.duration)}</td>
                                                            </tr>
                                                        ))}
                                            </tbody>
                                        );
                                    })}
                                </table>

                                <TablePagination
                                    totalNumberOfRows={expandedVisibleJobs.length}
                                    currentPage={page + 1}
                                    rowsPerPage={rowsPerPage}
                                    rowsPerPageOptions={[50, 25, 10]}
                                    style={{fontSize: '11px', minHeight: '32px'}}
                                    onPageChange={nextPage => setPage(nextPage - 1)}
                                    onRowsPerPageChange={nextRowsPerPage => {
                                        setRowsPerPage(nextRowsPerPage);
                                        setPage(0);
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </ModalBody>
                <ModalFooter>
                    <Button label="Close" variant="ghost" size="default" onClick={onClose}/>
                </ModalFooter>
            </>
        </Modal>
    );
};

BackgroundJobsDialog.propTypes = {
    isOpen: PropTypes.bool.isRequired,
    onClose: PropTypes.func.isRequired,
    onExited: PropTypes.func.isRequired,
    isInitialShowAll: PropTypes.bool,
    siteKey: PropTypes.string,
    path: PropTypes.string
};
